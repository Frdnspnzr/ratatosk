import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fakeFetch } from "../sources/fake.ts";
import { createTestDatabase } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";
import { DnsError, type DnsLookup } from "./resolve.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
let base: string;
let clock: Date;
let records: Record<string, string[]>;
let asked: (string | null)[];
let router: string;
let web: string;
let spare: string;
let site: string;
let nested: string;

const dns: DnsLookup = async (name, resolver) => {
  asked.push(resolver);
  if (name === "silent.example.com") throw new DnsError("The resolver didn't answer in time.");
  return { addresses: records[name] ?? [], cnames: [] };
};

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.close());

async function create(path: string, body: unknown): Promise<string> {
  const res = await world.owner.post(`${base}/${path}`, body);
  expect(res.status, path).toBe(201);
  return (await json<{ id: string }>(res)).id;
}

beforeEach(async () => {
  await database.reset();
  clock = new Date("2026-03-01T12:00:00Z");
  records = { "www.example.com": ["192.0.2.10"] };
  asked = [];
  world = await createWorld(database, {
    deps: { dns, now: () => clock, connector: { fetch: () => fakeFetch, inspect } as never },
  });
  base = `/workspaces/${world.home}`;
  const lan = await create("networks", { name: "LAN", kind: "lan", ranges: ["192.0.2.0/24"] });
  const device = async (name: string, address: string) => {
    const id = await create("devices", { name, form: "physical", roles: ["server"] });
    await create(`devices/${id}/interfaces`, {
      networkId: lan,
      addresses: [{ address, method: "static" }],
    });
    return id;
  };
  web = await device("web", "192.0.2.10");
  spare = await device("spare", "192.0.2.11");
  router = await device("router", "192.0.2.1");
  site = await create("services", { name: "Docker", hostId: web });
  nested = await create("services", { name: "Website", parentId: site });
});

const inspect = async () => {
  throw new Error("not asked");
};

interface Domain {
  id: string;
  name: string;
  state: string;
  message: string;
}
const domains = async () =>
  (await json<{ domains: Domain[] }>(await world.viewer.get(`${base}/inventory`))).domains;
const statusOf = async (id: string) =>
  (
    await json<{ things: Record<string, { status: string }> }>(
      await world.viewer.get(`${base}/status`),
    )
  ).things[id]?.status;

const www = () => ({
  name: "WWW.example.com.",
  expectation: { type: "service", serviceId: nested },
});

describe("domains", () => {
  it("looks a new domain up and follows the service to another host", async () => {
    const id = await create("domains", www());
    expect(await domains()).toMatchObject([{ name: "www.example.com", state: "ok" }]);
    expect(await statusOf(id)).toBe("ok");
    expect(asked).toEqual([null]);

    // No lookup in between: the verdict follows what is documented.
    const moved = await world.owner.put(`${base}/services/${site}`, {
      name: "Docker",
      hostId: spare,
    });
    expect(moved.status).toBe(204);
    expect((await domains())[0]).toMatchObject({
      state: "down",
      message: "Points at 192.0.2.10, which is not a known address of spare",
    });
    expect(await statusOf(id)).toBe("down");
  });

  it("compares a device and a fixed address, with a resolver of its own", async () => {
    await create("domains", {
      name: "www.example.com",
      expectation: { type: "device", deviceId: router },
      resolver: "192.0.2.53",
    });
    await create("domains", {
      name: "www.example.com",
      expectation: { type: "addresses", addresses: ["192.0.2.10"] },
    });
    expect(asked).toEqual(["192.0.2.53", null]);
    expect((await domains()).map((d) => d.state).sort()).toEqual(["down", "ok"]);
  });

  it("is unknown without an answer and after too long without a lookup", async () => {
    await create("domains", { ...www(), name: "silent.example.com" });
    expect((await domains())[0]).toMatchObject({
      state: "unknown",
      message: "The resolver didn't answer in time.",
    });
    await create("domains", www());
    clock = new Date(clock.getTime() + 20 * 60_000);
    expect((await domains()).map((d) => d.state)).toEqual(["unknown", "unknown"]);
  });

  it("is affected when what it points at is down", async () => {
    const id = await create("domains", www());
    await create("checks", { deviceId: web, config: { type: "ping", host: "192.0.2.10" } });
    await database.client.exec("update checks set state = 'down', last_checked_at = now()");
    await database.client.query("update checks set last_checked_at = $1", [clock]);
    expect(await statusOf(id)).toBe("affected");
  });

  it("keeps what a domain points at from being deleted, and can be paused", async () => {
    const id = await create("domains", www());
    const refused = await world.owner.delete(`${base}/services/${nested}`);
    expect(refused.status).toBe(409);
    expect((await json<{ message: string }>(refused)).message).toContain("www.example.com");
    await create("domains", {
      name: "gw.example.com",
      expectation: { type: "device", deviceId: router },
    });
    expect((await world.owner.delete(`${base}/devices/${router}`)).status).toBe(409);
    const paused = await world.editor.post(`${base}/pause`, {
      kind: "domain",
      id,
      paused: true,
    });
    expect(paused.status).toBe(204);
    expect(await statusOf(id)).toBe("paused");
    expect((await world.owner.delete(`${base}/domains/${id}`)).status).toBe(204);
  });

  it("is set up by owners only, within their workspace", async () => {
    expect((await world.editor.post(`${base}/domains`, www())).status).toBe(403);
    const elsewhere = await world.owner.post(`/workspaces/${world.other}/domains`, www());
    expect(elsewhere.status).toBe(404);
    const id = await create("domains", www());
    expect((await world.outsider.post(`${base}/domains/${id}/lookup`)).status).toBe(404);
    const foreign = `/workspaces/${world.other}/domains/${id}`;
    expect((await world.owner.delete(foreign)).status).toBe(404);
    expect((await world.owner.post(`${base}/domains`, www())).status).toBe(409);
  });
});
