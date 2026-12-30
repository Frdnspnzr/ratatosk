import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createJobHealth } from "../lib/job-health.ts";
import { createTestDatabase } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";
import { pingAll } from "./ping.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
let path: string;
let pinged: string[];
let answer: number;
let clock: Date;

const fake = (async (input) => {
  pinged.push(String(input));
  return new Response("OK", { status: answer });
}) satisfies typeof fetch;

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.close());

beforeEach(async () => {
  await database.reset();
  pinged = [];
  answer = 200;
  clock = new Date("2026-03-01T12:00:00Z");
  world = await createWorld(database, { fetch: fake, deps: { now: () => clock } });
  path = `/workspaces/${world.home}/heartbeat`;
});

const url = "https://checks.example.com/ping/abc";
const read = async () =>
  json<{ url: string | null; lastPingAt: string | null; error: string }>(
    await world.owner.get(path),
  );
const deps = () => ({ db: database.db, fetch: fake, now: () => clock });

describe("heartbeat", () => {
  it("pings right away and then whenever the job runs", async () => {
    expect((await world.owner.put(path, { url })).status).toBe(200);
    expect(await read()).toMatchObject({ url, lastPingAt: clock.toISOString(), error: "" });
    await pingAll(deps(), []);
    expect(pinged).toEqual([url, url]);
    await world.owner.put(path, { url: null });
    await pingAll(deps(), []);
    expect(pinged).toHaveLength(2);
  });

  it("says why it didn't work, without repeating the address", async () => {
    answer = 404;
    await world.owner.put(path, { url });
    const { error, lastPingAt } = await read();
    expect(error).toBe("The address answered 404.");
    expect(lastPingAt).toBeNull();
  });

  it("stays silent while a job is stuck", async () => {
    await world.owner.put(path, { url });
    pinged = [];
    const health = createJobHealth(() => clock);
    const succeeded = health.watch("statuses", 180);
    clock = new Date(clock.getTime() + 181_000);
    await pingAll(deps(), health.stale());
    expect(pinged).toEqual([]);
    expect((await read()).error).toContain("statuses");
    succeeded();
    await pingAll(deps(), health.stale());
    expect(pinged).toEqual([url]);
    expect((await read()).error).toBe("");
  });

  it("is the owner's alone", async () => {
    expect((await world.editor.get(path)).status).toBe(403);
    expect((await world.editor.put(path, { url })).status).toBe(403);
    expect((await world.outsider.get(path)).status).toBe(404);
  });
});
