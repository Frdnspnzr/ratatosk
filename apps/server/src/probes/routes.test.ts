import { afterAll, beforeEach, expect, it } from "vitest";
import { createTestApp, createTestDatabase } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";
import { MAX_PROBES } from "./routes.ts";

const TOKEN = "probe-token-probe-token-probe-token";
const database = await createTestDatabase();
afterAll(() => database.close());

let now = new Date("2026-01-01T12:00:00Z");
const later = (seconds: number) => {
  now = new Date(now.getTime() + seconds * 1000);
};
const deps = { probeToken: TOKEN as string | undefined, now: () => now };

const report = {
  name: "apphost",
  version: "test",
  interfaces: [{ name: "eth0", mac: "02:00:00:00:00:0a", addresses: ["192.0.2.10/24"] }],
};
/** Like the probe: no session, no browser headers. */
function send(body: unknown = report, token: string | null = TOKEN, options = { deps }) {
  return createTestApp(database.db, options).app.request("/api/probe/report", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token !== null && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
}

interface Listed {
  configured: boolean;
  probes: Record<string, unknown>[];
}
const list = async (world: World, workspaceId = world.home) =>
  json<Listed>(await world.owner.get(`/workspaces/${workspaceId}/probes`));

beforeEach(async () => {
  now = new Date("2026-01-01T12:00:00Z");
  await database.reset();
});

it("registers a probe with its first report and shows it to members", async () => {
  const world = await createWorld(database, { deps });
  expect(await list(world)).toEqual({ configured: true, probes: [] });
  const res = await send();
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ nextReportSeconds: 30 });
  expect((await list(world)).probes).toEqual([
    {
      id: expect.any(String),
      ...report,
      sameVersion: true,
      connected: true,
      connectedSince: "2026-01-01T12:00:00.000Z",
      lastSeenAt: "2026-01-01T12:00:00.000Z",
    },
  ]);
  expect((await world.viewer.get(`/workspaces/${world.home}/probes`)).status).toBe(200);
});

it("belongs to one workspace only", async () => {
  const world = await createWorld(database, { deps });
  await send();
  expect((await list(world, world.other)).probes).toEqual([]);
  expect((await world.outsider.get(`/workspaces/${world.home}/probes`)).status).toBe(404);
  const id = (await list(world)).probes[0]?.id;
  expect((await world.owner.delete(`/workspaces/${world.other}/probes/${id}`)).status).toBe(404);
  expect((await list(world)).probes).toHaveLength(1);
});

it("tracks since when a probe is connected", async () => {
  const world = await createWorld(database, { deps });
  await send();
  later(60);
  await send({ ...report, version: "newer", interfaces: [] });
  expect((await list(world)).probes).toMatchObject([
    {
      connected: true,
      connectedSince: "2026-01-01T12:00:00.000Z",
      lastSeenAt: "2026-01-01T12:01:00.000Z",
      version: "newer",
      sameVersion: false,
      interfaces: [],
    },
  ]);

  later(3600);
  expect((await list(world)).probes).toMatchObject([
    { connected: false, lastSeenAt: "2026-01-01T12:01:00.000Z" },
  ]);
  await send();
  expect((await list(world)).probes).toMatchObject([
    { connected: true, connectedSince: "2026-01-01T13:01:00.000Z" },
  ]);
});

it("refuses reports without the right token", async () => {
  await createWorld(database, { deps });
  expect((await send(report, null)).status).toBe(401);
  expect((await send(report, `${TOKEN}x`)).status).toBe(401);
  expect((await send(report, "")).status).toBe(401);
});

it("accepts no probe without a configured token", async () => {
  const none = { deps: { ...deps, probeToken: undefined } };
  const world = await createWorld(database, none);
  expect((await send(report, "undefined", none)).status).toBe(404);
  expect((await send(report, null, none)).status).toBe(404);
  expect(await list(world)).toEqual({ configured: false, probes: [] });
});

it("asks to wait until the installation has an owner", async () => {
  expect((await send()).status).toBe(503);
});

it("creates the owner's workspace in single-person mode if the probe is first", async () => {
  const options = { deps, singlePerson: true };
  const owner = createTestApp(database.db, options).client();
  await owner.signUp("owner@example.com");
  expect((await send(report, TOKEN, options)).status).toBe(200);
  const { workspaces } = await json<{ workspaces: { id: string }[] }>(await owner.get("/me"));
  expect(workspaces).toHaveLength(1);
  const probes = await json<Listed>(await owner.get(`/workspaces/${workspaces[0]?.id}/probes`));
  expect(probes.probes).toHaveLength(1);
});

it("rejects malformed reports", async () => {
  await createWorld(database, { deps });
  for (const bad of [
    { ...report, name: " " },
    { ...report, name: "x".repeat(101) },
    { ...report, interfaces: [{ name: "eth0", mac: "nonsense", addresses: [] }] },
    { ...report, interfaces: [{ name: "eth0", mac: null, addresses: ["192.0.2.10"] }] },
    {},
  ])
    expect((await send(bad)).status).toBe(400);
});

it("limits how many probes can register", async () => {
  await createWorld(database, { deps });
  for (let i = 0; i < MAX_PROBES; i++)
    expect((await send({ ...report, name: `probe-${i}` })).status).toBe(200);
  expect((await send({ ...report, name: "one-more" })).status).toBe(409);
  expect((await send({ ...report, name: "probe-0" })).status).toBe(200);
});

it("lets editors remove a probe, not viewers", async () => {
  const world = await createWorld(database, { deps });
  await send();
  const path = `/workspaces/${world.home}/probes/${(await list(world)).probes[0]?.id}`;
  expect((await world.viewer.delete(path)).status).toBe(403);
  expect((await world.editor.delete(path)).status).toBe(204);
  expect((await world.editor.delete(path)).status).toBe(404);
  expect((await world.editor.delete(`/workspaces/${world.home}/probes/nonsense`)).status).toBe(404);
  expect((await list(world)).probes).toEqual([]);
});
