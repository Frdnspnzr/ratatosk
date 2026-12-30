import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";

interface Inventory {
  devices: { id: string; interfaces: { wifiId: string | null }[] }[];
  connections: {
    id: string;
    a: { type: string; id: string };
    b: { type: string; id: string };
    cableType: string;
    lengthCm: number | null;
    hardwareId: string | null;
  }[];
  wifis: { id: string; accessPointIds: string[] }[];
}

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
let base: string;

beforeEach(async () => {
  database ??= await createTestDatabase();
  await database.reset();
  world = await createWorld(database);
  base = `/workspaces/${world.home}`;
});
afterAll(() => database?.close());

const inventory = async () => json<Inventory>(await world.owner.get(`${base}/inventory`));

async function create(path: string, body: unknown): Promise<string> {
  const res = await world.editor.post(`${base}/${path}`, body);
  expect(res.status, path).toBe(201);
  return (await json<{ id: string }>(res)).id;
}
const refusal = async (res: Response) => {
  expect(res.status).toBe(409);
  return (await json<{ error: string }>(res)).error;
};

const newDevice = (name: string, roles: string[] = ["client"]) =>
  create("devices", { name, form: "physical", roles });
const device = (id: string) => ({ type: "device" as const, id });
const point = (id: string) => ({ type: "point" as const, id });

describe("connections", () => {
  it("goes between devices and connection points, with a cable's properties", async () => {
    const pc = await newDevice("pc");
    const socket = await create("connection-points", { name: "Office", kind: "wall_socket" });
    const cable = await create("hardware", { category: "Cable", quantity: 2 });
    const body = {
      kind: "cable",
      a: device(pc),
      b: point(socket),
      cableType: "Cat 6",
      lengthCm: 200,
      hardwareId: cable,
    };
    const id = await create("connections", body);
    expect((await inventory()).connections).toEqual([
      expect.objectContaining({ id, a: device(pc), b: point(socket), cableType: "Cat 6" }),
    ]);

    expect(await refusal(await world.editor.delete(`${base}/connection-points/${socket}`))).toBe(
      "in_use",
    );
    // A wireless link has none of it, and can't end at a passive point.
    const other = await newDevice("other");
    await world.editor.put(`${base}/connections/${id}`, {
      ...body,
      kind: "wireless",
      b: device(other),
    });
    expect((await inventory()).connections[0]).toMatchObject({
      cableType: "",
      lengthCm: null,
      hardwareId: null,
    });
    expect(
      await refusal(await world.editor.post(`${base}/connections`, { ...body, kind: "wireless" })),
    ).toBe("passive_end");
    expect(
      await refusal(await world.editor.post(`${base}/connections`, { ...body, b: device(pc) })),
    ).toBe("same_end");

    // Deleting a device takes its connections along.
    expect((await world.editor.delete(`${base}/devices/${pc}`)).status).toBe(204);
    expect((await inventory()).connections).toEqual([]);
    expect((await world.editor.delete(`${base}/connection-points/${socket}`)).status).toBe(204);
  });

  it("counts cables and devices against the units of hardware", async () => {
    const cable = await create("hardware", { category: "Cable" });
    const [a, b] = [await newDevice("a"), await newDevice("b")];
    const body = { kind: "cable", a: device(a), b: device(b), hardwareId: cable };
    const id = await create("connections", body);
    expect(await refusal(await world.editor.post(`${base}/connections`, body))).toBe(
      "units_in_use",
    );
    expect(
      await refusal(
        await world.editor.post(`${base}/devices`, {
          name: "c",
          form: "physical",
          roles: [],
          hardwareId: cable,
        }),
      ),
    ).toBe("units_in_use");
    // Saving it again doesn't count it twice.
    expect((await world.editor.put(`${base}/connections/${id}`, body)).status).toBe(204);
    expect((await world.editor.delete(`${base}/hardware/${cable}`)).status).toBe(204);
    expect((await inventory()).connections[0]?.hardwareId).toBeNull();
  });

  it("stays inside the workspace and needs the role editor", async () => {
    const pc = await newDevice("pc");
    const elsewhere = await json<{ id: string }>(
      await world.owner.post(`/workspaces/${world.other}/devices`, {
        name: "foreign",
        form: "physical",
        roles: [],
      }),
    );
    const body = { kind: "cable", a: device(pc), b: device(elsewhere.id) };
    expect((await world.editor.post(`${base}/connections`, body)).status).toBe(404);
    expect((await world.viewer.post(`${base}/connections`, body)).status).toBe(403);
    expect((await world.outsider.post(`${base}/connections`, body)).status).toBe(404);
  });
});

describe("wifi", () => {
  const lan = () => create("networks", { name: "LAN", kind: "lan" });

  it("is broadcast by access points and joined by interfaces of its network", async () => {
    const networkId = await lan();
    const otherNetwork = await create("networks", { name: "Guests", kind: "lan" });
    const ap = await newDevice("ap", ["access_point"]);
    const server = await newDevice("server", ["server"]);
    const wifi = { ssid: "Home", networkId, accessPointIds: [ap, ap] };
    const wifiId = await create("wifis", wifi);
    expect((await inventory()).wifis[0]?.accessPointIds).toEqual([ap]);

    const interfaces = `${base}/devices/${server}/interfaces`;
    expect(
      await refusal(await world.editor.post(interfaces, { networkId: otherNetwork, wifiId })),
    ).toBe("wifi_network");
    const interfaceId = await create(`devices/${server}/interfaces`, { networkId, wifiId });

    const path = `${base}/wifis/${wifiId}`;
    expect(await refusal(await world.editor.delete(path))).toBe("in_use");
    expect(await refusal(await world.editor.put(path, { ...wifi, networkId: otherNetwork }))).toBe(
      "in_use",
    );
    expect(await refusal(await world.editor.delete(`${base}/networks/${networkId}`))).toBe(
      "in_use",
    );
    expect(
      await refusal(
        await world.editor.put(`${base}/devices/${ap}`, {
          name: "ap",
          form: "physical",
          roles: ["switch"],
        }),
      ),
    ).toBe("role_in_use");

    await world.editor.delete(`${interfaces}/${interfaceId}`);
    expect((await world.editor.delete(path)).status).toBe(204);
  });

  it("is broadcast by access points only", async () => {
    const networkId = await lan();
    const pc = await newDevice("pc");
    expect(
      await refusal(
        await world.editor.post(`${base}/wifis`, {
          ssid: "Home",
          networkId,
          accessPointIds: [pc],
        }),
      ),
    ).toBe("role_missing");
  });

  it("goes with its workspace, as do connections", async () => {
    const networkId = await lan();
    const ap = await newDevice("ap", ["access_point"]);
    const pc = await newDevice("pc");
    const wifiId = await create("wifis", { ssid: "Home", networkId, accessPointIds: [ap] });
    await create(`devices/${pc}/interfaces`, { networkId, wifiId });
    const line = await create("connection-points", { name: "Line", kind: "provider_line" });
    await create("connections", { kind: "cable", a: device(ap), b: point(line) });
    expect((await world.owner.delete(base)).status).toBe(204);
  });
});
