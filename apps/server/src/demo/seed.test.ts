import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { fakeConnector, fakeDns } from "../sources/fake.ts";
import { createTestApp, createTestDatabase, TEST_SETUP_TOKEN } from "../test/harness.ts";
import { demoDataset } from "./dataset.ts";
import { seedDemo } from "./seed.ts";

const TODAY = "2026-08-12";

describe("demo data set", () => {
  it("is the same every time for the same day", () => {
    expect(demoDataset({ today: TODAY })).toEqual(demoDataset({ today: TODAY }));
  });
});

// Seeding goes through the whole API; a busy CI runner needs more than the default 5 s.
describe("seedDemo", { timeout: 30_000 }, () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeEach(async () => {
    database ??= await createTestDatabase();
    await database.reset();
  });
  afterAll(() => database?.close());

  it("loads the data set through the API", async () => {
    const dataset = demoDataset({ today: TODAY });
    const connector = fakeConnector(dataset.infrastructure);
    const { client } = createTestApp(database.db, {
      today: () => TODAY,
      deps: { connector, dns: fakeDns(dataset.dns) },
    });
    // Explicit: the test app shares workspaces, whatever mode the app is in.
    expect(
      await seedDemo({
        setupToken: TEST_SETUP_TOKEN,
        db: database.db,
        client,
        dataset,
        today: TODAY,
        singlePerson: false,
      }),
    ).toEqual({ workspaces: 2 });

    const owner = client();
    await owner.post("/auth/sign-in/email", dataset.owner);
    const workspaces = (await (await owner.get("/workspaces")).json()) as {
      id: string;
      name: string;
    }[];
    expect(workspaces.map((w) => w.name)).toEqual([dataset.main.name, dataset.second.name]);
    const main = workspaces[0];
    if (!main) throw new Error("no main workspace");

    const members = (await (await owner.get(`/workspaces/${main.id}/members`)).json()) as unknown[];
    expect(members).toHaveLength(2);
    const invitations = (await (
      await owner.get(`/workspaces/${main.id}/invitations`)
    ).json()) as unknown[];
    expect(invitations).toHaveLength(1);
  });

  it("loads only the owner and the main workspace in single-person mode", async () => {
    const dataset = demoDataset({ today: TODAY });
    const { client } = createTestApp(database.db, {
      today: () => TODAY,
      singlePerson: true,
      deps: { connector: fakeConnector(dataset.infrastructure), dns: fakeDns(dataset.dns) },
    });
    expect(
      await seedDemo({
        setupToken: TEST_SETUP_TOKEN,
        db: database.db,
        client,
        dataset,
        today: TODAY,
        singlePerson: true,
      }),
    ).toEqual({ workspaces: 1 });

    const owner = client();
    await owner.post("/auth/sign-in/email", dataset.owner);
    const me = (await (await owner.get("/me")).json()) as {
      workspaces: { id: string; name: string }[];
    };
    expect(me.workspaces.map((w) => w.name)).toEqual([dataset.main.name]);

    const base = `/workspaces/${me.workspaces[0]?.id}`;
    const inventory = (await (await owner.get(`${base}/inventory`)).json()) as {
      devices: { name: string; roles: string[]; interfaces: { gateway: boolean }[] }[];
    };
    expect(inventory.devices).toHaveLength(dataset.main.devices.length);
    const router = inventory.devices.find((d) => d.name === "router");
    expect(router?.roles).toEqual(["router", "internet_gateway", "switch", "access_point"]);
    expect(router?.interfaces.some((i) => i.gateway)).toBe(true);

    const { things } = (await (await owner.get(`${base}/status`)).json()) as {
      things: Record<string, { status: string | null }>;
    };
    const statuses = Object.values(things).map((t) => t.status);
    for (const status of ["ok", "warning", "down", "affected"]) expect(statuses).toContain(status);

    const { hosts } = (await (await owner.get(`${base}/discovery`)).json()) as {
      hosts: { deviceId: string | null; ignored: boolean }[];
    };
    expect(hosts.filter((h) => !h.deviceId && !h.ignored)).toHaveLength(3);
    expect(hosts.filter((h) => h.ignored)).toHaveLength(1);

    const { channels } = (await (await owner.get(`${base}/notifications/channels`)).json()) as {
      channels: { failing: boolean }[];
    };
    expect(channels).toMatchObject([{ failing: false }]);

    const { objects } = (await (await owner.get(`${base}/source-objects`)).json()) as {
      objects: {
        name: string;
        deviceId: string | null;
        clusterId: string | null;
        storageId: string | null;
        serviceId: string | null;
      }[];
    };
    expect(
      objects
        .filter((o) => !o.deviceId && !o.clusterId && !o.storageId && !o.serviceId)
        .map((o) => o.name)
        .sort(),
    ).toEqual(["dns", "doorbell", "offsite copy", "tablet", "windows-test"]);
  });
});
