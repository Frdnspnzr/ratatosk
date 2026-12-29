import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestClient } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";

interface Inventory {
  locations: { id: string; name: string }[];
  networks: { id: string; name: string; kind: string; ranges: string[] }[];
  devices: {
    id: string;
    name: string;
    hardwareId: string | null;
    interfaces: { id: string; mac: string | null; addresses: { address: string }[] }[];
  }[];
  hardware: { id: string; priceMinor: number | null }[];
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

const inventory = async (client: TestClient = world.owner, workspace = world.home) =>
  json<Inventory>(await client.get(`/workspaces/${workspace}/inventory`));

async function create(path: string, body: unknown): Promise<string> {
  const res = await world.editor.post(`${base}/${path}`, body);
  expect(res.status, path).toBe(201);
  return (await json<{ id: string }>(res)).id;
}
const refusal = async (res: Response) => {
  expect(res.status).toBe(409);
  return json<{ error: string; message: string }>(res);
};

const router = { name: "router", form: "physical", roles: ["router", "switch"] };
const lan = { name: "LAN", kind: "lan", ranges: ["192.0.2.77/24"] };

describe("inventory", () => {
  it("starts with a location and the internet", async () => {
    const { locations, networks } = await inventory();
    expect(locations.map((l) => l.name)).toEqual(["Home"]);
    expect(networks.map((n) => [n.name, n.kind])).toEqual([["Internet", "internet"]]);
  });

  it("keeps the internet as it is", async () => {
    const [internet] = (await inventory()).networks;
    const path = `${base}/networks/${internet?.id}`;
    expect((await refusal(await world.owner.delete(path))).error).toBe("built_in");
    expect((await refusal(await world.owner.put(path, lan))).error).toBe("built_in");
  });

  it("refuses to delete a location or network that is in use, and names what uses it", async () => {
    const [home] = (await inventory()).locations;
    const networkId = await create("networks", lan);
    const deviceId = await create("devices", { ...router, locationId: home?.id });
    await create(`devices/${deviceId}/interfaces`, { networkId });

    for (const path of [`locations/${home?.id}`, `networks/${networkId}`]) {
      const body = await refusal(await world.editor.delete(`${base}/${path}`));
      expect(body.message).toContain("router");
    }
    expect((await world.editor.delete(`${base}/devices/${deviceId}`)).status).toBe(204);
    expect((await world.editor.delete(`${base}/networks/${networkId}`)).status).toBe(204);
    expect((await world.editor.delete(`${base}/locations/${home?.id}`)).status).toBe(204);
  });

  it("keeps location names unique", async () => {
    expect(
      (await refusal(await world.editor.post(`${base}/locations`, { name: "home" }))).error,
    ).toBe("name_taken");
  });

  it("normalizes ranges, addresses and MAC addresses", async () => {
    const networkId = await create("networks", lan);
    const deviceId = await create("devices", router);
    await create(`devices/${deviceId}/interfaces`, {
      networkId,
      mac: "00-00-5E-00-53-01",
      addresses: [{ address: "2001:DB8:0:0::1", method: "static" }],
    });
    const state = await inventory();
    expect(state.networks.find((n) => n.id === networkId)?.ranges).toEqual(["192.0.2.0/24"]);
    expect(state.devices[0]?.interfaces[0]).toMatchObject({
      mac: "00:00:5e:00:53:01",
      addresses: [{ address: "2001:db8::1" }],
    });
  });

  it("refuses to remove the role a gateway needs", async () => {
    const networkId = await create("networks", lan);
    const deviceId = await create("devices", router);
    await create(`devices/${deviceId}/interfaces`, { networkId, gateway: true });
    const body = await refusal(
      await world.editor.put(`${base}/devices/${deviceId}`, { ...router, roles: ["switch"] }),
    );
    expect(body).toMatchObject({ error: "role_in_use" });
    expect(body.message).toContain("LAN");
  });

  it("has one gateway per network, and only a router", async () => {
    const networkId = await create("networks", lan);
    const first = await create("devices", router);
    await create(`devices/${first}/interfaces`, { networkId, gateway: true });
    const second = await create("devices", { ...router, name: "other" });
    const nas = await create("devices", { name: "nas", form: "physical", roles: ["storage"] });
    const add = (id: string) =>
      world.editor.post(`${base}/devices/${id}/interfaces`, { networkId, gateway: true });
    expect((await refusal(await add(second))).error).toBe("gateway_taken");
    expect((await refusal(await add(nas))).error).toBe("role_missing");
  });

  it("creates a device with its hardware and keeps to the quantity", async () => {
    const newHardware = { category: "Router", priceMinor: 12999, currency: "EUR" };
    const deviceId = await create("devices", { ...router, newHardware });
    const state = await inventory();
    const [item] = state.hardware;
    expect(item?.priceMinor).toBe(12999);
    expect(state.devices[0]?.hardwareId).toBe(item?.id);

    const linked = { ...router, name: "second", hardwareId: item?.id };
    expect((await refusal(await world.editor.post(`${base}/devices`, linked))).error).toBe(
      "units_in_use",
    );
    // Deleting the hardware leaves the device.
    expect((await world.editor.delete(`${base}/hardware/${item?.id}`)).status).toBe(204);
    expect((await inventory()).devices.find((d) => d.id === deviceId)?.hardwareId).toBeNull();
  });

  it("refuses a price that isn't whole minor units or has no currency", async () => {
    for (const price of [{ priceMinor: 12.5, currency: "EUR" }, { priceMinor: 100 }]) {
      const res = await world.editor.post(`${base}/hardware`, { category: "Disk", ...price });
      expect(res.status).toBe(400);
    }
  });

  it("is read by viewers, changed only by editors, and invisible to others", async () => {
    expect((await world.viewer.get(`${base}/inventory`)).status).toBe(200);
    expect((await world.viewer.post(`${base}/devices`, router)).status).toBe(403);
    expect((await world.outsider.get(`${base}/inventory`)).status).toBe(404);
    expect((await world.outsider.post(`${base}/devices`, router)).status).toBe(404);
  });

  it("goes with its workspace, links and all", async () => {
    const [home] = (await inventory()).locations;
    const networkId = await create("networks", lan);
    const newHardware = { category: "Router", locationId: home?.id };
    const deviceId = await create("devices", { ...router, locationId: home?.id, newHardware });
    await create(`devices/${deviceId}/interfaces`, { networkId, gateway: true });
    expect((await world.owner.delete(base)).status).toBe(204);
  });

  it("takes no ids of another workspace", async () => {
    const there = await inventory(world.owner, world.other);
    const locationId = there.locations[0]?.id;
    const networkId = there.networks[0]?.id;
    const deviceId = await create("devices", router);
    expect((await world.owner.post(`${base}/devices`, { ...router, locationId })).status).toBe(404);
    expect(
      (await world.owner.post(`${base}/devices/${deviceId}/interfaces`, { networkId })).status,
    ).toBe(404);
    expect((await world.owner.delete(`${base}/locations/${locationId}`)).status).toBe(404);
    expect(
      (await world.owner.delete(`/workspaces/${world.other}/devices/${deviceId}`)).status,
    ).toBe(404);
  });
});
