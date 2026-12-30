import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SourceConnector } from "../sources/connect.ts";
import { type FakeInfrastructure, fakeFetch } from "../sources/fake.ts";
import { createTestDatabase } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
let fake: FakeInfrastructure;
let base: string;
let clock: Date;
let asked: string[];

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.close());

beforeEach(async () => {
  await database.reset();
  clock = new Date("2026-03-01T12:00:00Z");
  asked = [];
  fake = {
    permissions: [],
    cluster: null,
    nodes: [],
    guests: [],
    leases: [],
    hetzner: {
      networks: [{ id: 7, name: "cloud", range: "198.51.100.0/24" }],
      servers: [
        {
          id: 1,
          name: "web1",
          status: "running",
          publicIp: "203.0.113.20",
          privateNets: [{ network: 7, ip: "198.51.100.2", mac: "86:00:00:00:00:01" }],
          cores: 2,
          cpu: 40,
          in: 1000,
          out: 2000,
        },
      ],
      volumes: [{ id: 3, name: "data", server: 1, sizeGb: 10 }],
      storageBoxes: [{ id: 4, name: "backups", size: 1000, used: 990 }],
    },
  };
  const answer = fakeFetch(fake);
  const connector: SourceConnector = {
    fetch: () => async (input, init) => {
      asked.push(String(input));
      return answer(input, init);
    },
    inspect: async () => {
      throw new Error("not asked");
    },
  };
  world = await createWorld(database, { deps: { connector, now: () => clock } });
  base = `/workspaces/${world.home}`;
});

interface Inventory {
  devices: {
    id: string;
    name: string;
    form: string;
    interfaces: { networkId: string; addresses: { address: string }[] }[];
  }[];
  networks: { id: string; name: string; kind: string; ranges: string[] }[];
  services: { id: string }[];
  storages: {
    id: string;
    name: string;
    kind: string;
    deviceId: string | null;
    serviceIds: string[];
    attachmentFrom: string | null;
    delivered: { capacityBytes: number | null; usedBytes: number | null } | null;
    problems: string[];
  }[];
}
type Things = Record<string, { status: string | null; causes: string[] }>;

const inventory = async () => json<Inventory>(await world.owner.get(`${base}/inventory`));
const things = async () =>
  (await json<{ things: Things }>(await world.owner.get(`${base}/status`))).things;

async function create(path: string, body: object) {
  const res = await world.owner.post(`${base}/${path}`, body);
  expect(res.status).toBe(201);
  return (await json<{ id: string }>(res)).id;
}

const server = (name: string) => create("devices", { name, form: "physical", roles: ["server"] });

describe("storage", () => {
  it("is attached, used by services and keeps its device from being deleted", async () => {
    const nas = await server("nas");
    const app = await create("services", { name: "Photos", hostId: nas });
    const share = await create("storages", {
      name: "photos",
      kind: "share",
      deviceId: nas,
      serviceIds: [app],
    });
    expect((await inventory()).storages).toMatchObject([
      { name: "photos", deviceId: nas, serviceIds: [app], delivered: null },
    ]);
    const res = await world.owner.request("DELETE", `${base}/devices/${nas}`);
    expect(res.status).toBe(409);
    expect((await world.owner.request("DELETE", `${base}/storages/${share}`)).status).toBe(204);
    expect((await inventory()).services).toHaveLength(1);
  });

  it("affects the services that use it when its device is down", async () => {
    const nas = await server("nas");
    const host = await server("app");
    const app = await create("services", { name: "Photos", hostId: host });
    const share = await create("storages", { name: "photos", kind: "share", deviceId: nas });
    await world.owner.request("PUT", `${base}/services/${app}`, {
      name: "Photos",
      hostId: host,
      storageIds: [share],
    });
    await create("checks", { deviceId: nas, config: { type: "ping", host: "192.0.2.5" } });
    await database.db.execute("update checks set state = 'down', last_checked_at = '2026-03-01Z'");
    clock = new Date("2026-03-01T00:00:30Z");
    const status = await things();
    expect(status[share]).toMatchObject({ status: "affected", causes: [nas] });
    expect(status[app]).toMatchObject({ status: "affected", causes: [nas] });
  });

  it("is checked like a service, and only within its workspace", async () => {
    const id = await create("storages", { name: "bucket", kind: "bucket" });
    await create("checks", {
      storageId: id,
      config: { type: "http", url: "https://s3.example.com" },
    });
    const other = await world.outsider.post(`/workspaces/${world.other}/checks`, {
      storageId: id,
      config: { type: "ping", host: "192.0.2.5" },
    });
    expect(other.status).not.toBe(201);
    const foreign = await world.owner.post(`/workspaces/${world.other}/storages`, {
      name: "x",
      kind: "disk",
      deviceId: await server("nas"),
    });
    expect(foreign.status).toBe(404);
    const viewer = await world.viewer.post(`${base}/storages`, { name: "x", kind: "disk" });
    expect(viewer.status).toBe(403);
  });
});

describe("a Hetzner source", () => {
  const hetzner = { kind: "hetzner", name: "Cloud", secret: "token" };

  async function createAll() {
    const res = await world.owner.post(`${base}/sources`, hetzner);
    expect(res.status).toBe(201);
    const { objects } = await json<{ objects: { id: string }[] }>(
      await world.owner.get(`${base}/source-objects`),
    );
    const made = await world.owner.post(`${base}/source-objects/create`, {
      ids: objects.map((o) => o.id),
    });
    expect(made.status).toBe(204);
  }

  it("needs only a token and sends it nowhere but to Hetzner", async () => {
    await world.owner.post(`${base}/sources`, { ...hetzner, url: "https://evil.example.com" });
    expect(asked.length).toBeGreaterThan(0);
    for (const url of asked) {
      expect(new URL(url).host).toMatch(/^api\.hetzner\.(cloud|com)$/);
    }
  });

  it("creates hosted servers with their addresses, private networks and storage", async () => {
    await createAll();
    const { devices, networks, storages } = await inventory();
    const [web1] = devices;
    expect(web1).toMatchObject({ name: "web1", form: "hosted" });
    const cloud = networks.find((n) => n.name === "cloud");
    expect(cloud).toMatchObject({ kind: "provider", ranges: ["198.51.100.0/24"] });
    const internet = networks.find((n) => n.kind === "internet");
    // Created in one go, so in no particular order.
    expect(web1?.interfaces).toHaveLength(2);
    expect(web1?.interfaces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          networkId: internet?.id,
          addresses: [expect.objectContaining({ address: "203.0.113.20" })],
        }),
        expect.objectContaining({
          networkId: cloud?.id,
          addresses: [expect.objectContaining({ address: "198.51.100.2" })],
        }),
      ]),
    );
    expect(storages).toMatchObject([
      {
        name: "backups",
        kind: "storage_box",
        deviceId: null,
        delivered: { capacityBytes: 1000, usedBytes: 990 },
        problems: ["99 % used"],
      },
      {
        name: "data",
        kind: "volume",
        deviceId: web1?.id,
        attachmentFrom: "Cloud",
        delivered: { capacityBytes: 10 * 1024 ** 3, usedBytes: null },
      },
    ]);
  });

  it("warns for a full storage without affecting what uses it", async () => {
    await createAll();
    const { devices, storages } = await inventory();
    const box = storages[0]?.id as string;
    const app = await create("services", { name: "Backup", hostId: devices[0]?.id });
    await world.owner.request("PUT", `${base}/services/${app}`, {
      name: "Backup",
      hostId: devices[0]?.id,
      storageIds: [box],
    });
    const status = await things();
    expect(status[box]?.status).toBe("warning");
    expect(status[app]?.status).not.toBe("affected");
  });

  it("says which metrics it doesn't have", async () => {
    await createAll();
    const [web1] = (await inventory()).devices;
    const { metrics } = await json<{
      metrics: { metric: string; value: number | null; unavailable: string | null }[];
    }>(await world.owner.get(`${base}/devices/${web1?.id}/metrics`));
    expect(metrics).toMatchObject([
      { metric: "cpu", value: 40 },
      { metric: "memory", value: null, unavailable: "Hetzner doesn't say." },
      { metric: "disk", value: null, unavailable: "Hetzner doesn't say." },
      { metric: "network_in", value: 1000 },
      { metric: "network_out", value: 2000 },
    ]);
  });

  it("keeps the attachment to itself while it delivers it", async () => {
    await createAll();
    const volume = (await inventory()).storages.find((s) => s.name === "data");
    const res = await world.owner.request("PUT", `${base}/storages/${volume?.id}`, {
      name: "data",
      kind: "volume",
    });
    expect(res.status).toBe(409);
  });
});
