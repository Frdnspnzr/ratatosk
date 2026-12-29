import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, createTestDatabase, type TestClient } from "../test/harness.ts";
import { json } from "../test/world.ts";

const TOKEN = "probe-token-probe-token-probe-token-123";

interface Status {
  things: Record<string, { status: string | null; causes: string[] }>;
  events: { thingName: string; from: string | null; to: string | null }[];
}

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createTestApp>;
let owner: TestClient;
let base: string;
let clock: Date;

beforeEach(async () => {
  database ??= await createTestDatabase();
  await database.reset();
  clock = new Date("2026-05-01T12:00:00Z");
  app = createTestApp(database.db, { deps: { probeToken: TOKEN, now: () => clock } });
  owner = app.client();
  await owner.signUp("owner@example.com");
  const workspace = await json<{ id: string }>(await owner.post("/workspaces", { name: "Home" }));
  base = `/workspaces/${workspace.id}`;
});
afterAll(() => database?.close());

async function create(path: string, body: unknown): Promise<string> {
  const res = await owner.post(`${base}/${path}`, body);
  expect(res.status, `${path} ${await res.clone().text()}`).toBe(201);
  return (await json<{ id: string }>(res)).id;
}
const refused = async (res: Response) => {
  expect(res.status).toBe(409);
  return (await json<{ error: string }>(res)).error;
};

const probe = () => app.client({ headers: { authorization: `Bearer ${TOKEN}` } });
const report = async () =>
  json<{ checks?: { id: string }[] }>(
    await probe().post("/probe/report", {
      name: "apphost",
      version: "test",
      canCheck: true,
      interfaces: [],
    }),
  );
async function results(outcome: string, ...ids: string[]) {
  clock = new Date(clock.getTime() + 60_000);
  await report();
  const res = await probe().post("/probe/results", {
    results: ids.map((id) => ({ id, outcome, message: "" })),
  });
  expect(res.status).toBe(204);
}
const state = async () => json<Status>(await owner.get(`${base}/status`));

const server = (name: string, extra: object = {}) =>
  create("devices", { name, form: "physical", roles: ["server"], ...extra });
const vm = (name: string, extra: object) =>
  create("devices", { name, form: "virtual", roles: ["server"], ...extra });
const ping = (deviceId: string) =>
  create("checks", { deviceId, config: { type: "ping", host: "192.0.2.1" } });

describe("clusters and virtual devices", () => {
  it("takes servers as nodes and keeps their role", async () => {
    const node = await server("pve1");
    const cluster = await create("clusters", { name: "pve", nodeIds: [node] });
    await vm("vm", { runsOnClusterId: cluster, currentNodeId: node });
    const change = { name: "pve1", form: "physical", roles: ["switch"] };
    expect(await refused(await owner.put(`${base}/devices/${node}`, change))).toBe("role_in_use");
    expect(await refused(await owner.delete(`${base}/clusters/${cluster}`))).toBe("in_use");
  });

  it("refuses cycles", async () => {
    const a = await server("a");
    const b = await vm("b", { runsOnDeviceId: a });
    const loop = { name: "a", form: "virtual", roles: ["server"], runsOnDeviceId: b };
    expect(await refused(await owner.put(`${base}/devices/${a}`, loop))).toBe("cycle");

    const cluster = await create("clusters", { name: "pve", nodeIds: [a] });
    const guest = await vm("guest", { runsOnClusterId: cluster });
    const both = { name: "pve", nodeIds: [a, guest] };
    expect(await refused(await owner.put(`${base}/clusters/${cluster}`, both))).toBe("cycle");
  });
});

describe("services", () => {
  it("runs in a host or a service, without cycles, and blocks deletion of what it runs in", async () => {
    const host = await server("host");
    const docker = await create("services", { name: "Docker", hostId: host });
    const app = await create("services", { name: "App", parentId: docker });
    const loop = { name: "Docker", parentId: app };
    expect(await refused(await owner.put(`${base}/services/${docker}`, loop))).toBe("cycle");
    expect(await refused(await owner.delete(`${base}/services/${docker}`))).toBe("in_use");
    expect(await refused(await owner.delete(`${base}/devices/${host}`))).toBe("in_use");
    for (const body of [{ name: "x" }, { name: "x", hostId: host, parentId: docker }]) {
      expect((await owner.post(`${base}/services`, body)).status).toBe(400);
    }
    const script = { name: "x", hostId: host, urls: ["javascript:alert(1)"] };
    expect((await owner.post(`${base}/services`, script)).status).toBe(400);
  });
});

describe("checks and status", () => {
  it("hands the probe the checks and is down after three failures, with what it affects", async () => {
    const host = await server("host");
    const app = await create("services", { name: "App", hostId: host });
    const check = await ping(host);
    expect((await report()).checks).toMatchObject([{ id: check }]);
    await results("ok", check);
    expect((await state()).things[app]?.status).toBeNull();

    await results("failed", check);
    await results("failed", check);
    expect((await state()).things[host]?.status).toBe("ok");
    await results("failed", check);
    const after = await state();
    expect(after.things[host]?.status).toBe("down");
    expect(after.things[app]).toEqual({ status: "affected", causes: [host] });
    expect(after.events.map((e) => [e.thingName, e.to])).toContainEqual(["host", "down"]);
  });

  it("is unknown, not down, once the probe is gone", async () => {
    const host = await server("host");
    await results("ok", await ping(host));
    clock = new Date(clock.getTime() + 600_000);
    expect((await state()).things[host]?.status).toBe("unknown");
  });

  it("stores each change once", async () => {
    const host = await server("host");
    await results("ok", await ping(host));
    await state();
    await state();
    expect((await state()).events.filter((e) => e.to === "ok")).toHaveLength(1);
  });

  it("pauses a thing", async () => {
    const host = await server("host");
    await results("ok", await ping(host));
    const res = await owner.post(`${base}/pause`, { kind: "device", id: host, paused: true });
    expect(res.status).toBe(204);
    expect((await state()).things[host]?.status).toBe("paused");
  });

  it("doesn't monitor a device that is only a client", async () => {
    const phone = await create("devices", { name: "phone", form: "physical", roles: ["client"] });
    const res = await owner.post(`${base}/checks`, {
      deviceId: phone,
      config: { type: "ping", host: "192.0.2.9" },
    });
    expect(await refused(res)).toBe("client_only");
  });
});

describe("targets taken from an interface", () => {
  async function setup() {
    const network = await create("networks", {
      name: "LAN",
      kind: "lan",
      ranges: ["192.0.2.0/24"],
    });
    const host = await server("host");
    const entry = (address: string, hostname = "host.example.com") => ({
      networkId: network,
      hostname,
      addresses: [{ address, method: "dhcp" }],
    });
    const id = await create(`devices/${host}/interfaces`, entry("192.0.2.10"));
    const url = `${base}/devices/${host}/interfaces/${id}`;
    return { host, id, url, entry };
  }
  const handedOut = async () =>
    ((await report()).checks ?? []).map((c) => (c as unknown as { config: object }).config);

  it("follows the interface", async () => {
    const { host, id, url, entry } = await setup();
    await create("checks", {
      deviceId: host,
      config: { type: "ping", host: { interfaceId: id, use: "address" } },
    });
    await create("checks", {
      deviceId: host,
      config: {
        type: "http",
        url: { interfaceId: id, use: "hostname", scheme: "http", port: 8080, path: "health" },
      },
    });
    expect(await handedOut()).toMatchObject([
      { host: "192.0.2.10" },
      { url: "http://host.example.com:8080/health" },
    ]);
    const changed = await owner.put(url, entry("192.0.2.20", "new.example.com"));
    expect(changed.status).toBe(204);
    expect(await handedOut()).toMatchObject([
      { host: "192.0.2.20" },
      { url: "http://new.example.com:8080/health" },
    ]);
  });

  it("is unknown once there is nothing to take, and keeps the interface", async () => {
    const { host, id, url, entry } = await setup();
    const check = await create("checks", {
      deviceId: host,
      config: { type: "tcp", host: { interfaceId: id, use: "hostname" }, port: 22 },
    });
    await results("ok", check);
    expect(await refused(await owner.delete(url))).toBe("in_use");
    await owner.put(url, entry("192.0.2.10", ""));
    expect((await report()).checks).toEqual([]);
    expect((await state()).things[host]?.status).toBe("unknown");
  });

  it("only takes an interface of the checked device that has the target", async () => {
    const { id } = await setup();
    const other = await server("other");
    const config = { type: "ping", host: { interfaceId: id, use: "address" } };
    expect((await owner.post(`${base}/checks`, { deviceId: other, config })).status).toBe(404);
  });
});
