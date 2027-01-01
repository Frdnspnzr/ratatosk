import { DEFAULT_RULES } from "@ratatosk/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checks, notificationChannels, notificationMessages } from "../db/schema.ts";
import { SecretBox } from "../lib/secret-box.ts";
import { APP_URL, createTestDatabase } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";
import { notifyAll } from "./run.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
let base: string;
let clock: Date;
let sent: { url: string; title: string; message: string; token: string | null }[];
let answer: number;

const secrets = new SecretBox("test-secret-test-secret-test-secret-00");
const fake = (async (input, init) => {
  const body = JSON.parse(String(init?.body));
  const token = new Headers(init?.headers).get("authorization");
  if (answer === 200) sent.push({ url: String(input), ...body, token });
  return new Response("{}", { status: answer });
}) satisfies typeof fetch;

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.close());

beforeEach(async () => {
  await database.reset();
  sent = [];
  answer = 200;
  clock = new Date("2026-03-01T12:00:00Z");
  world = await createWorld(database, { fetch: fake, deps: { now: () => clock } });
  base = `/workspaces/${world.home}`;
});

const channel = {
  kind: "ntfy",
  name: "Phone",
  enabled: true,
  timeZone: "Europe/Vienna",
  rules: DEFAULT_RULES,
  settings: { url: "https://ntfy.example.com", topic: "home" },
  secret: "tk_secret",
};

async function create(path: string, body: unknown): Promise<string> {
  const res = await world.owner.post(`${base}/${path}`, body);
  expect(res.status, `${path} ${await res.clone().text()}`).toBe(201);
  return (await json<{ id: string }>(res)).id;
}
const addChannel = (more: object = {}) => create("notifications/channels", { ...channel, ...more });

interface Shown {
  id: string;
  hasSecret: boolean;
  failing: boolean;
  lastError: string;
  lastSuccessAt: string | null;
}
const list = async () => {
  const res = await world.owner.get(`${base}/notifications/channels`);
  return (await json<{ channels: Shown[] }>(res)).channels;
};
const only = async () => {
  const [first] = await list();
  if (!first) throw new Error("no channel");
  return first;
};

/** A server with a check that answers as told. */
async function server(name: string) {
  const deviceId = await create("devices", { name, form: "physical", roles: ["server"] });
  await create("checks", { deviceId, config: { type: "ping", host: "192.0.2.1" } });
  const set = (state: "ok" | "down") =>
    database.db
      .update(checks)
      .set({ state, message: state === "ok" ? "" : "No answer", lastCheckedAt: clock })
      .where(eq(checks.deviceId, deviceId));
  await set("ok");
  return { deviceId, set };
}

const deps = () => ({ db: database.db, fetch: fake, secrets, now: () => clock, appUrl: APP_URL });
const failures: unknown[] = [];
/** Lets time pass, with the checks answering as before, and runs the job. */
async function run(minutes = 0) {
  clock = new Date(clock.getTime() + minutes * 60_000);
  await database.db.update(checks).set({ lastCheckedAt: clock });
  await notifyAll(deps(), (error) => failures.push(error));
  expect(failures).toEqual([]);
}

describe("channels", () => {
  it("never sends a stored token back and keeps it encrypted", async () => {
    await addChannel();
    const res = await world.owner.get(`${base}/notifications/channels`);
    const text = await res.text();
    expect(text).not.toContain("tk_secret");
    expect(text).toContain('"hasSecret":true');
    const [row] = await database.db.select().from(notificationChannels);
    expect(row?.secret).not.toContain("tk_secret");
    expect(secrets.open(row?.secret ?? "")).toBe("tk_secret");
  });

  it("sends a stored token only to the server it was entered for", async () => {
    const id = await addChannel();
    const path = `${base}/notifications/channels/${id}`;
    const elsewhere = { url: "https://other.example.com", topic: "home" };
    const test = { kind: "ntfy", settings: elsewhere, secret: "", channelId: id };
    expect((await world.owner.post(`${base}/notifications/test`, test)).status).toBe(409);
    const moved = { ...channel, settings: elsewhere, secret: "" };
    expect((await world.owner.put(path, moved)).status).toBe(409);
    expect(sent).toEqual([]);

    // Another topic on the same server keeps it; null removes it.
    const topic = { url: "https://ntfy.example.com", topic: "other" };
    expect((await world.owner.put(path, { ...moved, settings: topic })).status).toBe(204);
    expect((await only()).hasSecret).toBe(true);
    expect((await world.owner.put(path, { ...moved, secret: null })).status).toBe(204);
    expect((await only()).hasSecret).toBe(false);
  });

  it("sends a test with the values of the form, before they are saved", async () => {
    const test = { kind: "ntfy", settings: channel.settings, secret: "tk_new" };
    expect((await world.owner.post(`${base}/notifications/test`, test)).status).toBe(204);
    expect(sent).toMatchObject([{ topic: "home", token: "Bearer tk_new" }]);
    expect(await list()).toEqual([]);
    answer = 401;
    const res = await world.owner.post(`${base}/notifications/test`, test);
    expect(res.status).toBe(409);
    expect((await json<{ message: string }>(res)).message).toContain("not accepted");
  });

  it("refuses bad settings and time zones", async () => {
    const path = `${base}/notifications/channels`;
    const settings = { url: "nowhere", topic: "home" };
    expect((await world.owner.post(path, { ...channel, settings })).status).toBe(409);
    expect((await world.owner.post(path, { ...channel, timeZone: "No/Where" })).status).toBe(400);
  });

  it("is the owner's alone, within the workspace", async () => {
    const id = await addChannel();
    const path = `${base}/notifications/channels`;
    const test = { kind: "ntfy", settings: channel.settings };
    for (const person of [world.editor, world.viewer]) {
      expect((await person.get(path)).status).toBe(403);
      expect((await person.post(path, channel)).status).toBe(403);
      expect((await person.put(`${path}/${id}`, channel)).status).toBe(403);
      expect((await person.delete(`${path}/${id}`)).status).toBe(403);
      expect((await person.post(`${base}/notifications/test`, test)).status).toBe(403);
    }
    expect((await world.outsider.get(path)).status).toBe(404);
    // The owner of both can't reach it through the other workspace.
    const other = `/workspaces/${world.other}/notifications`;
    expect((await world.owner.put(`${other}/channels/${id}`, channel)).status).toBe(404);
    expect((await world.owner.delete(`${other}/channels/${id}`)).status).toBe(404);
    const enabled = { enabled: false };
    expect((await world.owner.post(`${other}/channels/${id}/enabled`, enabled)).status).toBe(404);
    const borrowed = { ...test, channelId: id };
    expect((await world.owner.post(`${other}/test`, borrowed)).status).toBe(404);
    expect(sent).toEqual([]);
    expect((await world.owner.delete(`${path}/${id}`)).status).toBe(204);
    expect(await list()).toEqual([]);
  });
});

describe("notifying", () => {
  it("sends one message for what became due, and one when it works again", async () => {
    const nas = await server("nas");
    const web = await server("web");
    await create("services", { name: "Photos", hostId: nas.deviceId });
    await addChannel();
    await run();
    await nas.set("down");
    await web.set("down");
    await run(1);
    await run(4);
    expect(sent).toEqual([]);
    await run(1);
    expect(sent).toMatchObject([{ title: "2 down", token: "Bearer tk_secret" }]);
    expect(sent[0]?.message).toContain("Down: nas\nSince 1 Mar 2026, 13:01\nNo answer");
    expect(sent[0]?.message).toContain("Affects Photos (nas)");
    await run(1);
    expect(sent).toHaveLength(1);

    await nas.set("ok");
    await run(1);
    expect(sent[1]).toMatchObject({ title: "OK: nas" });
    expect(sent[1]?.message).toContain("From 1 Mar 2026, 13:01 to 1 Mar 2026, 13:08 (7 min)");
    expect(sent[1]?.message).toContain(`${APP_URL}${base}/devices/${nas.deviceId}`);
  });

  it("reports a problem that already exists when a channel is created", async () => {
    const nas = await server("nas");
    await nas.set("down");
    await world.owner.get(`${base}/status`);
    clock = new Date(clock.getTime() + 60 * 60_000);
    await addChannel();
    await run();
    expect(sent).toMatchObject([{ title: "Down: nas" }]);
  });

  it("forgets what a channel had open and waiting when it is switched off", async () => {
    const nas = await server("nas");
    const id = await addChannel({ rules: { ...DEFAULT_RULES, down: 0 } });
    await nas.set("down");
    answer = 500;
    await run();
    const path = `${base}/notifications/channels/${id}/enabled`;
    expect((await world.owner.post(path, { enabled: false })).status).toBe(204);
    expect(await database.db.select().from(notificationMessages)).toEqual([]);
    expect(await only()).toMatchObject({ failing: false, lastError: "" });
    answer = 200;
    await run(1);
    expect(sent).toEqual([]);
    // Switched on again, it is like a new one.
    await world.owner.post(path, { enabled: true });
    await run(1);
    expect(sent).toMatchObject([{ title: "Down: nas" }]);
  });

  it("retries in order, with the original times, and shows that it fails", async () => {
    const nas = await server("nas");
    await addChannel({ rules: { ...DEFAULT_RULES, down: 0 } });
    await nas.set("down");
    answer = 500;
    await run();
    expect(await only()).toMatchObject({
      failing: true,
      lastError: "The server answered 500.",
      lastSuccessAt: null,
    });
    await nas.set("ok");
    await run(10);
    expect(await database.db.select().from(notificationMessages)).toHaveLength(2);

    // Nothing is kept in memory: a restarted app finds the waiting messages in the database.
    answer = 200;
    await run(10);
    expect(sent.map((m) => m.title)).toEqual(["Down: nas", "OK: nas"]);
    expect(sent[0]?.message).toContain("Since 1 Mar 2026, 13:00");
    expect(await only()).toMatchObject({ failing: false, lastError: "The server answered 500." });
    expect(await database.db.select().from(notificationMessages)).toEqual([]);
  });

  it("gives a message up after 24 hours", async () => {
    const nas = await server("nas");
    await addChannel({ rules: { ...DEFAULT_RULES, down: 0 } });
    await nas.set("down");
    answer = 500;
    await run();
    await run(23 * 60);
    expect(await database.db.select().from(notificationMessages)).toHaveLength(1);
    await run(61);
    expect(await database.db.select().from(notificationMessages)).toEqual([]);
    expect(await only()).toMatchObject({ failing: true });
    answer = 200;
    await run(1);
    expect(sent).toEqual([]);
  });

  it("keeps working through the other channels when one server fails", async () => {
    const nas = await server("nas");
    await addChannel({ rules: { ...DEFAULT_RULES, down: 0 }, secret: "" });
    await addChannel({
      name: "Broken",
      rules: { ...DEFAULT_RULES, down: 0 },
      settings: { url: "https://broken.example.com", topic: "home" },
    });
    await nas.set("down");
    clock = new Date(clock.getTime() + 60_000);
    const failing = (async (input, init) =>
      String(input).includes("broken")
        ? new Response("", { status: 502 })
        : fake(input, init)) satisfies typeof fetch;
    await notifyAll({ ...deps(), fetch: failing }, (error) => failures.push(error));
    expect(sent).toHaveLength(1);
    expect((await list()).map((c) => c.failing)).toEqual([true, false]);
  });
});
