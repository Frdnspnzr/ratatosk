import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, createTestDatabase, type TestClient } from "../test/harness.ts";
import { json } from "../test/world.ts";
import { macVendor } from "./vendor.ts";

const TOKEN = "probe-token-probe-token-probe-token-123";

interface Discovery {
  scans: { id: string; status: string; ranges: string[]; error: string }[];
  hosts: {
    id: string;
    mac: string;
    addresses: string[];
    hostname: string;
    privateMac: boolean;
    ignored: boolean;
    deviceId: string | null;
  }[];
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

const probe = () => app.client({ headers: { authorization: `Bearer ${TOKEN}` } });

async function report(canScan = true) {
  const res = await probe().post("/probe/report", {
    name: "apphost",
    version: "test",
    canScan,
    interfaces: [{ name: "eth0", mac: "00:00:5e:00:53:10", addresses: ["192.0.2.10/24"] }],
  });
  return json<{ scan?: { id: string; ranges: string[] } }>(res);
}

const state = async () => json<Discovery>(await owner.get(`${base}/discovery`));

type Host = [ip: string, mac: string, hostname?: string];

/** A whole scan: asked for, collected by the probe and answered. */
async function scanFinds(...hosts: Host[]) {
  await report();
  expect((await owner.post(`${base}/discovery/scans`)).status).toBe(204);
  const { scan } = await report();
  if (!scan) throw new Error("no scan job");
  clock = new Date(clock.getTime() + 1000);
  const res = await probe().post(`/probe/scans/${scan.id}`, {
    name: "apphost",
    hosts: hosts.map(([ip, mac, hostname]) => ({ ip, mac, hostname: hostname ?? null })),
  });
  expect(res.status).toBe(204);
  return (await state()).hosts;
}

const createLan = () =>
  owner.post(`${base}/networks`, { name: "LAN", kind: "lan", ranges: ["192.0.2.0/24"] });

const ROUTER: Host = ["192.0.2.1", "00:00:5e:00:53:01", "router.example.com"];
const PHONE: Host = ["192.0.2.50", "02:00:5e:00:53:50", "phone.local"];

describe("discovery", () => {
  it("hands the probe one scan of its network", async () => {
    await report();
    await owner.post(`${base}/discovery/scans`);
    await owner.post(`${base}/discovery/scans`);
    expect((await report()).scan?.ranges).toEqual(["192.0.2.0/24"]);
    expect((await report()).scan).toBeUndefined();
    expect((await state()).scans).toMatchObject([{ status: "running" }]);
  });

  it("needs a connected probe that can scan", async () => {
    await report(false);
    expect((await owner.post(`${base}/discovery/scans`)).status).toBe(409);
    await report();
    clock = new Date(clock.getTime() + 600_000);
    expect((await owner.post(`${base}/discovery/scans`)).status).toBe(409);
  });

  it("gives up on a scan nobody answers", async () => {
    await report();
    await owner.post(`${base}/discovery/scans`);
    clock = new Date(clock.getTime() + 601_000);
    expect((await state()).scans).toMatchObject([{ status: "failed" }]);
  });

  it("takes results only with the token", async () => {
    await report();
    await owner.post(`${base}/discovery/scans`);
    const { scan } = await report();
    const body = { name: "apphost", hosts: [] };
    expect((await app.client().post(`/probe/scans/${scan?.id}`, body)).status).toBe(401);
    expect(
      (await probe().post(`/probe/scans/${scan?.id}`, { ...body, name: "other" })).status,
    ).toBe(404);
  });

  it("lists one row per MAC address", async () => {
    const hosts = await scanFinds(ROUTER, ["192.0.2.2", ROUTER[1]], PHONE);
    expect(hosts.map((h) => [h.addresses, h.privateMac])).toEqual([
      [["192.0.2.1", "192.0.2.2"], false],
      [["192.0.2.50"], true],
    ]);
  });

  it("creates several devices at once and knows them next time", async () => {
    const [router, phone] = await scanFinds(ROUTER, PHONE);
    const body = {
      hosts: [
        { hostId: router?.id, name: "router", roles: ["router"] },
        { hostId: phone?.id, name: "phone", roles: ["client"] },
      ],
    };
    // Without a network for the addresses nothing is created.
    expect((await owner.post(`${base}/discovery/devices`, body)).status).toBe(409);
    await createLan();
    expect((await owner.post(`${base}/discovery/devices`, body)).status).toBe(201);
    const again = await scanFinds(ROUTER, PHONE);
    expect(again.every((host) => host.deviceId !== null)).toBe(true);
    expect((await owner.post(`${base}/discovery/devices`, body)).status).toBe(409);
  });

  it("assigns a found host to a device", async () => {
    await createLan();
    const [router] = await scanFinds(ROUTER);
    const device = await json<{ id: string }>(
      await owner.post(`${base}/devices`, { name: "router", form: "physical", roles: [] }),
    );
    const res = await owner.post(`${base}/discovery/hosts/${router?.id}/assign`, {
      deviceId: device.id,
    });
    expect(res.status).toBe(204);
    expect((await state()).hosts[0]?.deviceId).toBe(device.id);
  });

  it("keeps a randomized address the same thing", async () => {
    const [phone] = await scanFinds(PHONE);
    await owner.post(`${base}/discovery/ignore`, { hostIds: [phone?.id], ignored: true });
    // The same phone with a new address and a new IP.
    const after = await scanFinds(["192.0.2.51", "06:00:5e:00:53:51", "phone.local"]);
    expect(after).toMatchObject([{ id: phone?.id, ignored: true, mac: "06:00:5e:00:53:51" }]);
    // Another phone with the same name, seen at the same time, is its own row.
    const both = await scanFinds(
      ["192.0.2.51", "06:00:5e:00:53:51", "phone.local"],
      ["192.0.2.52", "0a:00:5e:00:53:52", "phone.local"],
    );
    expect(both.map((h) => h.ignored)).toEqual([true, false]);
  });
});

describe("macVendor", () => {
  it("names the maker of a real address only", () => {
    expect(macVendor("00:00:5e:00:53:01")).toContain("IANA");
    expect(macVendor("02:00:5e:00:53:01")).toBeNull();
  });
});
