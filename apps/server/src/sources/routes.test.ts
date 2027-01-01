import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "../test/harness.ts";
import { createWorld, json, type World } from "../test/world.ts";
import type { SourceConnector } from "./connect.ts";
import { type FakeInfrastructure, fakeFetch } from "./fake.ts";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
let fake: FakeInfrastructure;
let base: string;
let lan: string;
let down = false;
let clock: Date;

/** What `www.example.com` points at. */
let records: string[] = [];
const dns = async () => ({ addresses: records, cnames: [] });

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.close());

beforeEach(async () => {
  await database.reset();
  down = false;
  clock = new Date("2026-03-01T12:00:00Z");
  fake = {
    permissions: ["Sys.Audit", "VM.Audit", "VM.GuestAgent.Audit"],
    cluster: "lab",
    nodes: [{ name: "pve1", ip: "192.0.2.8", online: true }],
    guests: [
      {
        vmid: 101,
        name: "apphost",
        type: "qemu",
        node: "pve1",
        status: "running",
        mac: "00:00:5e:00:53:10",
        address: "192.0.2.10",
        cpu: 10,
        memory: 50,
        disk: 85,
      },
    ],
    leases: [{ mac: "00:00:5e:00:53:21", ip: "192.0.2.21", hostname: "laptop", static: false }],
  };
  const answer = fakeFetch(fake);
  const connector: SourceConnector = {
    fetch: () => async (input, init) => {
      if (down) throw new TypeError("fetch failed", { cause: { code: "EHOSTUNREACH" } });
      return answer(input, init);
    },
    inspect: async () => {
      throw new Error("not asked");
    },
  };
  world = await createWorld(database, { deps: { connector, dns, now: () => clock } });
  base = `/workspaces/${world.home}`;
  lan = (
    await json<{ id: string }>(
      await world.owner.post(`${base}/networks`, {
        name: "LAN",
        kind: "lan",
        ranges: ["192.0.2.0/24"],
      }),
    )
  ).id;
});

const proxmox = {
  kind: "proxmox",
  name: "Lab",
  url: "https://pve.example.com:8006/",
  username: "ratatosk@pve!read",
  secret: "top-secret",
};
const adguard = {
  kind: "adguard",
  name: "DNS",
  url: "http://dns.example.com",
  username: "admin",
  secret: "password",
};

interface Objects {
  objects: {
    id: string;
    kind: string;
    name: string;
    gone: boolean;
    deviceId: string | null;
    clusterId: string | null;
    suggestion: string | null;
  }[];
}
interface Inventory {
  devices: {
    id: string;
    name: string;
    form: string;
    roles: string[];
    nodeOfId: string | null;
    runsOnClusterId: string | null;
    currentNodeId: string | null;
    placementFrom: string | null;
    problems: string[];
    interfaces: {
      id: string;
      networkId: string;
      name: string;
      mac: string | null;
      delivered: { source: string; by: string } | null;
      addresses: Record<string, unknown>[];
    }[];
  }[];
  clusters: { id: string; name: string }[];
}

const objects = async () =>
  (await json<Objects>(await world.owner.get(`${base}/source-objects`))).objects;
const inventory = async () => json<Inventory>(await world.owner.get(`${base}/inventory`));
const statusOf = async (id: string) =>
  (
    await json<{ things: Record<string, { status: string | null }> }>(
      await world.owner.get(`${base}/status`),
    )
  ).things[id]?.status;

async function addSource(input: object = proxmox) {
  const res = await world.owner.post(`${base}/sources`, input);
  expect(res.status).toBe(201);
  return (await json<{ id: string }>(res)).id;
}

async function createAll() {
  const ids = (await objects()).map((o) => o.id);
  const res = await world.owner.post(`${base}/source-objects/create`, { ids });
  expect(res.status).toBe(204);
  const { devices, clusters } = await inventory();
  const device = (name: string) => {
    const found = devices.find((d) => d.name === name);
    if (!found) throw new Error(`no device ${name}`);
    return found;
  };
  return { device, clusters };
}

describe("sources", () => {
  it("never sends the credential back and stores it encrypted", async () => {
    await addSource();
    const listed = await (await world.viewer.get(`${base}/sources`)).text();
    expect(listed).not.toContain("top-secret");
    expect(listed).not.toContain("secret");
    const { rows } = await database.client.query<{ secret: string }>("select secret from sources");
    expect(rows[0]?.secret).toMatch(/^v1\./);
    expect(rows[0]?.secret).not.toContain("top-secret");
  });

  it("saves only what can be read", async () => {
    down = true;
    const res = await world.owner.post(`${base}/sources`, proxmox);
    expect(res.status).toBe(409);
    expect(await res.text()).toContain("EHOSTUNREACH");
    expect(
      (await json<{ sources: unknown[] }>(await world.owner.get(`${base}/sources`))).sources,
    ).toEqual([]);
  });

  it("keeps the stored credential only for where it went before", async () => {
    const id = await addSource();
    const { secret: _, ...rest } = proxmox;
    const rename = await world.owner.put(`${base}/sources/${id}`, { ...rest, name: "Cluster" });
    expect(rename.status).toBe(204);
    const elsewhere = await world.owner.put(`${base}/sources/${id}`, {
      ...rest,
      url: "https://evil.example.org:8006",
    });
    expect(elsewhere.status).toBe(409);
    expect(await elsewhere.text()).toContain("Enter the credential again");
  });

  it("takes a renewed certificate, or a verifiable one, without the credential again", async () => {
    const pin = (byte: string) => Array(32).fill(byte).join(":");
    const id = await addSource({ ...proxmox, fingerprint: pin("AA") });
    const { secret: _, ...rest } = proxmox;
    const save = (fingerprint: string | null, url = rest.url) =>
      world.owner.put(`${base}/sources/${id}`, { ...rest, url, fingerprint });

    expect((await save(pin("BB"), "https://evil.example.org:8006")).status).toBe(409);
    expect((await save(pin("BB"))).status).toBe(204);
    expect((await save(null)).status).toBe(204);
    // Giving up verification is a new destination.
    const repinned = await save(pin("CC"));
    expect(repinned.status).toBe(409);
    expect(await repinned.text()).toContain("Enter the credential again");
  });

  it("is set up by owners only and stays in its workspace", async () => {
    expect((await world.editor.post(`${base}/sources`, proxmox)).status).toBe(403);
    expect((await world.editor.post(`${base}/sources/test`, proxmox)).status).toBe(403);
    const id = await addSource();
    expect((await world.outsider.get(`${base}/sources`)).status).toBe(404);
    const other = `/workspaces/${world.other}`;
    expect((await world.owner.delete(`${other}/sources/${id}`)).status).toBe(404);
    expect((await world.owner.post(`${other}/sources/${id}/sync`)).status).toBe(404);
    const ids = (await objects()).map((o) => o.id);
    expect((await world.owner.post(`${other}/source-objects/create`, { ids })).status).toBe(404);
  });
});

describe("objects", () => {
  it("become a cluster, nodes and virtual machines that know where they run", async () => {
    await addSource();
    const { device, clusters } = await createAll();
    const node = device("pve1");
    const vm = device("apphost");
    expect(node).toMatchObject({ form: "physical", nodeOfId: clusters[0]?.id });
    expect(vm).toMatchObject({
      form: "virtual",
      runsOnClusterId: clusters[0]?.id,
      currentNodeId: node.id,
      placementFrom: "Lab",
    });
    expect(vm.interfaces[0]).toMatchObject({ mac: "00:00:5e:00:53:10" });
  });

  it("are suggested for a device by MAC address, then by name", async () => {
    const create = async (name: string) =>
      (
        await json<{ id: string }>(
          await world.owner.post(`${base}/devices`, { name, form: "physical", roles: ["server"] }),
        )
      ).id;
    const byName = await create("PVE1");
    const byMac = await create("something");
    await world.owner.post(`${base}/devices/${byMac}/interfaces`, {
      networkId: lan,
      mac: "00:00:5e:00:53:10",
    });
    await addSource();
    const found = await objects();
    expect(found.find((o) => o.name === "pve1")?.suggestion).toBe(byName);
    const vm = found.find((o) => o.name === "apphost");
    expect(vm?.suggestion).toBe(byMac);

    await world.owner.post(`${base}/source-objects/assign`, {
      assignments: [{ id: vm?.id, targetId: byMac }],
    });
    expect((await inventory()).devices.find((d) => d.id === byMac)?.form).toBe("virtual");
  });

  it("keeps what comes from the source read-only", async () => {
    await addSource();
    const { device } = await createAll();
    const vm = device("apphost");
    const res = await world.owner.put(`${base}/devices/${vm.id}`, {
      name: "renamed",
      form: "virtual",
      roles: ["server"],
    });
    expect(res.status).toBe(409);
    expect(await res.text()).toContain("comes from Lab");
  });

  it("marks what disappears as gone, and doesn't delete it", async () => {
    const id = await addSource();
    const { device } = await createAll();
    const vm = device("apphost");
    fake.guests = [];
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await objects()).find((o) => o.name === "apphost")).toMatchObject({
      gone: true,
      deviceId: vm.id,
    });
    expect(await statusOf(vm.id)).toBe("unknown");
  });

  it("makes values unknown while the source can't be reached, and says why", async () => {
    const id = await addSource();
    const { device } = await createAll();
    const node = device("pve1");
    expect(await statusOf(node.id)).toBe("ok");
    down = true;
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect(await statusOf(node.id)).toBe("unknown");
    const { sources } = await json<{ sources: { error: string }[] }>(
      await world.owner.get(`${base}/sources`),
    );
    expect(sources[0]?.error).toContain("EHOSTUNREACH");
  });

  it("make a stopped machine down and a full disk a warning", async () => {
    const id = await addSource();
    const { device } = await createAll();
    const vm = device("apphost");
    expect(await statusOf(vm.id)).toBe("warning");
    const [guest] = fake.guests;
    if (guest) guest.status = "stopped";
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect(await statusOf(vm.id)).toBe("down");
  });
});

describe("interfaces of a source", () => {
  const said = (address: string) => ({ address, method: null, source: "Lab", delivered: true });
  const open = async (name: string) => {
    const device = (await inventory()).devices.find((d) => d.name === name);
    if (!device) throw new Error(`no device ${name}`);
    const [entry] = device.interfaces;
    return { device, entry, path: `${base}/devices/${device.id}/interfaces/${entry?.id}` };
  };
  const input = (values: object) => ({ networkId: lan, mac: "00:00:5e:00:53:10", ...values });

  it("follow a changed address, and only take further ones", async () => {
    const id = await addSource();
    await createAll();
    const { path } = await open("apphost");
    const extra = { address: "192.0.2.77", method: "static" };
    const saved = await world.owner.put(path, input({ name: "eth0", addresses: [extra] }));
    expect(saved.status).toBe(204);
    expect((await open("apphost")).entry).toMatchObject({
      name: "eth0",
      addresses: [said("192.0.2.10"), extra],
    });
    (fake.guests[0] as { address: string }).address = "192.0.2.20";
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await open("apphost")).entry?.addresses).toEqual([said("192.0.2.20"), extra]);
  });

  it("can't be deleted or become another one while the source has them", async () => {
    await addSource();
    await createAll();
    const vm = await open("apphost");
    expect(vm.entry?.delivered).toEqual({ source: "Lab", by: "mac" });
    expect((await world.owner.delete(vm.path)).status).toBe(409);
    expect((await world.owner.put(vm.path, input({ mac: null }))).status).toBe(409);
    const node = await open("pve1");
    expect(node.entry?.delivered).toEqual({ source: "Lab", by: "network" });
    const vpn = await json<{ id: string }>(
      await world.owner.post(`${base}/networks`, { name: "VPN", kind: "vpn", ranges: [] }),
    );
    expect((await world.owner.put(node.path, { networkId: vpn.id })).status).toBe(409);
  });

  it("come back when they are missing, and replace addresses copied before", async () => {
    const id = await addSource();
    await createAll();
    const vm = await open("apphost");
    await database.client.query("delete from interfaces where id = $1", [vm.entry?.id]);
    const node = await open("pve1");
    await database.client.query("update interfaces set addresses = $1 where id = $2", [
      JSON.stringify([{ address: "192.0.2.8", method: "static" }]),
      node.entry?.id,
    ]);
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await open("apphost")).entry?.addresses).toEqual([said("192.0.2.10")]);
    expect((await open("pve1")).entry?.id).toBe(node.entry?.id);
    (fake.nodes[0] as { ip: string }).ip = "192.0.2.9";
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await open("pve1")).entry?.addresses).toEqual([said("192.0.2.9")]);
  });

  it("are the documented ones of a device it is assigned to", async () => {
    const made = await world.owner.post(`${base}/devices`, {
      name: "my-vm",
      form: "physical",
      roles: ["server"],
    });
    const { id: deviceId } = await json<{ id: string }>(made);
    const address = { address: "192.0.2.10", method: "static" };
    await world.owner.post(`${base}/devices/${deviceId}/interfaces`, {
      networkId: lan,
      hostname: "vm.example.com",
      addresses: [address],
    });
    const before = (await open("my-vm")).entry;
    const sourceId = await addSource();
    const vm = (await objects()).find((o) => o.name === "apphost");
    const assign = (targetId: string | null) =>
      world.owner.post(`${base}/source-objects/assign`, {
        assignments: [{ id: vm?.id, targetId }],
      });
    expect((await assign(deviceId)).status).toBe(204);
    const { device, entry } = await open("my-vm");
    expect(device.interfaces).toHaveLength(1);
    expect(entry).toMatchObject({
      id: before?.id,
      mac: "00:00:5e:00:53:10",
      addresses: [said("192.0.2.10")],
    });

    // Without the source, what it said stays and is the user's again.
    await assign(null);
    expect((await open("my-vm")).entry).toMatchObject({ delivered: null, addresses: [address] });
    await assign(deviceId);
    expect((await world.owner.delete(`${base}/sources/${sourceId}`)).status).toBe(204);
    const after = await open("my-vm");
    expect(after.entry).toMatchObject({ delivered: null, addresses: [address] });
    expect((await world.owner.delete(after.path)).status).toBe(204);
  });
});

describe("IPv6 addresses", () => {
  const of = async (name: string) =>
    (await inventory()).devices.find((d) => d.name === name)?.interfaces[0];
  const live = (address: string, source: string) => ({
    address,
    method: null,
    source,
    delivered: true,
  });

  it("of a virtual machine follow the source, and stay while it is off", async () => {
    const guest = fake.guests[0] as FakeInfrastructure["guests"][number];
    guest.ipv6 = "2001:db8:1::10";
    const id = await addSource();
    await createAll();
    const v4 = live("192.0.2.10", "Lab");
    expect((await of("apphost"))?.addresses).toEqual([v4, live("2001:db8:1::10", "Lab")]);

    guest.ipv6 = "2001:db8:2::10";
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await of("apphost"))?.addresses).toEqual([v4, live("2001:db8:2::10", "Lab")]);

    guest.status = "stopped";
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await of("apphost"))?.addresses).toEqual([v4, live("2001:db8:2::10", "Lab")]);
  });

  it("are a target for checks where there is no other", async () => {
    const guest = fake.guests[0] as FakeInfrastructure["guests"][number];
    guest.address = "2001:db8:1::10";
    await addSource();
    const { device } = await createAll();
    const vm = device("apphost");
    const [entry] = vm.interfaces;
    const res = await world.owner.post(`${base}/checks`, {
      deviceId: vm.id,
      config: { type: "ping", host: { interfaceId: entry?.id, use: "address" } },
    });
    expect(res.status).toBe(201);
  });

  it("of a rented server are a range that domains may point into", async () => {
    fake.hetzner = {
      networks: [],
      servers: [
        {
          id: 1,
          name: "web1",
          status: "running",
          publicIp: "203.0.113.20",
          publicIpv6: "2001:db8:5::/64",
          privateNets: [],
          cores: 1,
          cpu: 1,
          in: 1,
          out: 1,
        },
      ],
      volumes: [],
      storageBoxes: [],
    };
    await addSource({ kind: "hetzner", name: "Cloud", secret: "token" });
    const { device } = await createAll();
    expect((await of("web1"))?.addresses).toEqual([
      live("203.0.113.20", "Cloud"),
      live("2001:db8:5::/64", "Cloud"),
    ]);
    const verdict = async () => {
      const { domains } = await json<{ domains: { state: string; message: string }[] }>(
        await world.owner.get(`${base}/inventory`),
      );
      return domains[0];
    };
    records = ["203.0.113.20", "2001:db8:5::1"];
    const expectation = { type: "device", deviceId: device("web1").id };
    const made = await world.owner.post(`${base}/domains`, {
      name: "www.example.com",
      expectation,
    });
    const { id } = await json<{ id: string }>(made);
    expect(await verdict()).toMatchObject({ state: "ok" });
    records = ["203.0.113.20", "2001:db8:6::1"];
    await world.owner.post(`${base}/domains/${id}/lookup`);
    expect(await verdict()).toMatchObject({
      state: "down",
      message: "Points at 2001:db8:6::1, which is not a known address of web1",
    });
  });
});

describe("leases", () => {
  it("show as addresses of the interface with their MAC address, read from the source", async () => {
    const id = await addSource(adguard);
    const [lease] = await objects();
    await world.owner.post(`${base}/source-objects/create`, { ids: [lease?.id] });
    const [laptop] = (await inventory()).devices;
    expect(laptop?.name).toBe("laptop");
    expect(laptop?.interfaces[0]?.addresses).toEqual([
      { address: "192.0.2.21", method: "dhcp", source: "DNS", delivered: true },
    ]);
    fake.leases = [];
    await world.owner.post(`${base}/sources/${id}/sync`);
    const [after] = (await inventory()).devices;
    expect(after?.interfaces[0]?.addresses).toEqual([expect.objectContaining({ gone: true })]);
  });

  it("give scan results their hostnames", async () => {
    await addSource(adguard);
    await database.client.exec(`
      insert into probes (workspace_id, name, version, interfaces, connected_since, last_seen_at)
      values ('${world.home}', 'p', 't', '[]', now(), now());
      insert into scans (workspace_id, probe_id, status, ranges)
      select workspace_id, id, 'done', '{192.0.2.0/24}' from probes;
      insert into discovered_hosts (workspace_id, mac, addresses, scan_id, first_seen_at, last_seen_at)
      select workspace_id, '00:00:5e:00:53:21', '{192.0.2.21}', id, now(), now() from scans;
    `);
    const { hosts } = await json<{ hosts: { hostname: string }[] }>(
      await world.owner.get(`${base}/discovery`),
    );
    expect(hosts[0]?.hostname).toBe("laptop");
  });
});

describe("addresses of a network", () => {
  interface Network {
    id: string;
    dhcpRanges: string[];
    dhcp: { range: string; source: string | null }[];
    seen: { address: string; name: string; source: string | null; lease: string | null }[];
  }
  const network = async () => {
    const { networks } = await json<{ networks: Network[] }>(
      await world.owner.get(`${base}/inventory`),
    );
    return networks.find((n) => n.id === lan) as Network;
  };
  const setRanges = (dhcpRanges: string[]) =>
    world.owner.put(`${base}/networks/${lan}`, {
      name: "LAN",
      kind: "lan",
      ranges: ["192.0.2.0/24"],
      dhcpRanges,
    });

  it("take the DHCP range from the source, and the one entered only without it", async () => {
    expect((await setRanges(["192.0.2.50 - 99"])).status).toBe(204);
    const entered = { range: "192.0.2.50-192.0.2.99", source: null };
    expect((await network()).dhcp).toEqual([entered]);

    fake.dhcpRange = { start: "192.0.2.100", end: "192.0.2.199" };
    const id = await addSource(adguard);
    const after = await network();
    expect(after.dhcp).toEqual([{ range: "192.0.2.100-192.0.2.199", source: "DNS" }]);
    expect(after.dhcpRanges).toEqual(["192.0.2.50-192.0.2.99"]);

    // One of a network that isn't documented.
    fake.dhcpRange = { start: "198.51.100.1", end: "198.51.100.9" };
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await network()).dhcp).toEqual([entered]);
  });

  it("refuse a DHCP range outside the network", async () => {
    const res = await setRanges(["198.51.100.1-198.51.100.9"]);
    expect(res.status).toBe(409);
    expect((await setRanges(["192.0.2.9-192.0.2.1"])).status).toBe(400);
  });

  it("include what sources and scans know without anybody having documented it", async () => {
    await addSource();
    await addSource(adguard);
    await database.client.exec(`
      insert into probes (workspace_id, name, version, interfaces, connected_since, last_seen_at)
      values ('${world.home}', 'p', 't', '[]', now(), now());
      insert into scans (workspace_id, probe_id, status, ranges)
      select workspace_id, id, 'done', '{192.0.2.0/24}' from probes;
      insert into discovered_hosts (workspace_id, mac, addresses, scan_id, first_seen_at, last_seen_at)
      select workspace_id, '00:00:5e:00:53:30', '{192.0.2.30}', id, now(), now() from scans;
    `);
    const summary = async () =>
      (await network()).seen
        .map((s) => `${s.address} ${s.name || "?"} ${s.source} ${s.lease}`)
        .sort();
    expect(await summary()).toEqual([
      "192.0.2.10 apphost Lab null",
      "192.0.2.21 laptop DNS dynamic",
      "192.0.2.30 ? null null",
      "192.0.2.8 pve1 Lab null",
    ]);
    // Documented, they are devices; leases stay, they say how an address came about.
    await createAll();
    expect(await summary()).toEqual(["192.0.2.21 laptop DNS dynamic", "192.0.2.30 ? null null"]);
  });
});

describe("metrics", () => {
  interface Metrics {
    metrics: {
      metric: string;
      sourceObjectId: string | null;
      value: number | null;
      warnAt: number | null;
      points: { avg: number | null }[];
    }[];
  }
  const metrics = async (deviceId: string, range = "day") =>
    (
      await json<Metrics>(
        await world.viewer.get(`${base}/devices/${deviceId}/metrics?range=${range}`),
      )
    ).metrics;

  it("draws curves for a day, a week and a year from what was read", async () => {
    const id = await addSource();
    const { device } = await createAll();
    const vm = device("apphost");
    for (const cpu of [20, 60]) {
      clock = new Date(clock.getTime() + 60_000);
      const [guest] = fake.guests;
      if (guest) guest.cpu = cpu;
      await world.owner.post(`${base}/sources/${id}/sync`);
    }
    for (const range of ["day", "week", "year"]) {
      const [cpu] = await metrics(vm.id, range);
      expect(cpu?.value).toBeCloseTo(60);
      expect(cpu?.points.at(-1)?.avg).toBeCloseTo(40);
    }
  });

  it("says when a metric has no source and lets the thresholds change", async () => {
    await addSource();
    const { device } = await createAll();
    const vm = device("apphost");
    const res = await world.editor.put(`${base}/devices/${vm.id}/metrics/disk`, {
      sourceObjectId: null,
      warnAt: 90,
      downAt: 95,
    });
    expect(res.status).toBe(204);
    expect(await statusOf(vm.id)).toBe("ok");
    const plain = (
      await json<{ id: string }>(
        await world.owner.post(`${base}/devices`, {
          name: "box",
          form: "physical",
          roles: ["server"],
        }),
      )
    ).id;
    expect((await metrics(plain)).map((m) => m.sourceObjectId)).toEqual([null, null, null]);
  });
});

describe("healthchecks", () => {
  const source = {
    kind: "healthchecks",
    name: "Cron",
    url: "https://checks.example.com",
    secret: "read-only-key",
  };
  const setUp = async () => {
    fake.healthchecks = [
      { name: "backup", status: "up" },
      { name: "sync", status: "up" },
    ];
    const host = await json<{ id: string }>(
      await world.owner.post(`${base}/devices`, {
        name: "box",
        form: "physical",
        roles: ["server"],
      }),
    );
    const service = await json<{ id: string }>(
      await world.owner.post(`${base}/services`, { name: "backup", hostId: host.id }),
    );
    const created = await world.owner.post(`${base}/sources`, source);
    expect(created.status).toBe(201);
    const { id } = await json<{ id: string }>(created);
    return { sourceId: id, serviceId: service.id };
  };
  const checks = async () =>
    (
      await json<{
        objects: { id: string; name: string; serviceId: string; suggestion: string | null }[];
      }>(await world.viewer.get(`${base}/source-objects`))
    ).objects;
  const statusOf = async (id: string) =>
    (
      await json<{ things: Record<string, { status: string }> }>(
        await world.viewer.get(`${base}/status`),
      )
    ).things[id]?.status;

  it("gives a service the status of the checks assigned to it, several of them", async () => {
    const { sourceId, serviceId } = await setUp();
    const found = await checks();
    expect(found.map((o) => [o.name, o.suggestion])).toEqual([
      ["backup", serviceId],
      ["sync", null],
    ]);
    const assigned = await world.editor.post(`${base}/source-objects/assign`, {
      assignments: found.map((o) => ({ id: o.id, targetId: serviceId })),
    });
    expect(assigned.status).toBe(204);
    expect(await statusOf(serviceId)).toBe("ok");

    const read = async (status: string) => {
      fake.healthchecks = [
        { name: "backup", status: "up" },
        { name: "sync", status },
      ];
      await world.editor.post(`${base}/sources/${sourceId}/sync`);
      return statusOf(serviceId);
    };
    expect(await read("grace")).toBe("warning");
    expect(await read("down")).toBe("down");
    const { services } = await json<{ services: { problems: string[] }[] }>(
      await world.viewer.get(`${base}/inventory`),
    );
    expect(services[0]?.problems).toEqual(["sync is down, says Cron"]);
    expect(await read("paused")).toBe("unknown");

    down = true;
    await world.editor.post(`${base}/sources/${sourceId}/sync`);
    expect(await statusOf(serviceId)).toBe("unknown");
  });

  it("assigns only to services of the workspace and creates nothing", async () => {
    await setUp();
    const [check] = await checks();
    const create = await world.editor.post(`${base}/source-objects/create`, { ids: [check?.id] });
    expect(create.status).toBe(409);
    const assign = await world.editor.post(`${base}/source-objects/assign`, {
      assignments: [{ id: check?.id, targetId: lan }],
    });
    expect(assign.status).toBe(404);
  });
});

describe("tailscale", () => {
  const source = { kind: "tailscale", name: "Tailnet", username: "client", secret: "secret" };
  const node = (id: string, name: string, addresses: string[], endpoints: string[] = []) => ({
    id,
    name,
    addresses,
    endpoints,
  });
  const V4 = "100.64.0.5";
  const V6 = "fd7a:115c:a1e0::5";
  const said = (address: string) => ({
    address,
    method: null,
    source: "Tailnet",
    delivered: true,
  });

  const createDevice = async (name: string, addresses: string[], networkId = lan) => {
    const { id } = await json<{ id: string }>(
      await world.owner.post(`${base}/devices`, { name, form: "physical", roles: ["server"] }),
    );
    const res = await world.owner.post(`${base}/devices/${id}/interfaces`, {
      networkId,
      addresses: addresses.map((address) => ({ address, method: "static" })),
    });
    expect(res.status).toBe(201);
    return id;
  };
  const createNetwork = async (name: string, kind: string, ranges: string[]) =>
    (await json<{ id: string }>(await world.owner.post(`${base}/networks`, { name, kind, ranges })))
      .id;
  const networksNow = async () =>
    (
      await json<{ networks: { id: string; name: string; kind: string; ranges: string[] }[] }>(
        await world.owner.get(`${base}/inventory`),
      )
    ).networks;
  const assign = async (name: string, targetId: string | null) => {
    const object = (await objects()).find((o) => o.name === name);
    const res = await world.editor.post(`${base}/source-objects/assign`, {
      assignments: [{ id: object?.id, targetId }],
    });
    expect(res.status).toBe(204);
  };
  const interfacesOf = async (id: string) =>
    (await inventory()).devices.find((d) => d.id === id)?.interfaces ?? [];

  it("delivers the addresses of a device, in a network of its own", async () => {
    fake.tailscale = [node("n1", "nas", [V4, V6])];
    const nas = await createDevice("nas", ["192.0.2.5"]);
    const id = await addSource(source);
    expect((await networksNow()).some((n) => n.name === "Tailscale")).toBe(false);
    await assign("nas", nas);

    const network = (await networksNow()).find((n) => n.name === "Tailscale");
    expect(network).toMatchObject({
      kind: "vpn",
      ranges: ["100.64.0.0/10", "fd7a:115c:a1e0::/48"],
    });
    const added = async () => (await interfacesOf(nas)).find((e) => e.networkId === network?.id);
    expect(await added()).toMatchObject({
      delivered: { source: "Tailnet", by: "network" },
      addresses: [said(V4), said(V6)],
    });

    fake.tailscale = [node("n1", "nas", ["100.64.0.6", V6])];
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await added())?.addresses).toEqual([said("100.64.0.6"), said(V6)]);
    expect(await interfacesOf(nas)).toHaveLength(2);

    await assign("nas", null);
    expect((await added())?.addresses).toEqual([
      { address: "100.64.0.6", method: "static" },
      { address: V6, method: "static" },
    ]);
  });

  it("uses the documented network, and never takes the LAN for it", async () => {
    fake.tailscale = [node("n1", "nas", [V4, V6]), node("n2", "six", ["fd7a:115c:a1e0::6"])];
    const vpn = await createNetwork("VPN", "vpn", ["100.64.0.0/10"]);
    const nas = await createDevice("nas", [V4], vpn);
    const six = await createDevice("six", ["192.0.2.6"]);
    await addSource(source);
    await assign("nas", nas);
    expect(await interfacesOf(nas)).toMatchObject([
      { networkId: vpn, addresses: [said(V4), said(V6)] },
    ]);
    await assign("six", six);
    const created = (await networksNow()).find((n) => n.name === "Tailscale");
    expect((await interfacesOf(six)).map((e) => e.networkId).sort()).toEqual(
      [lan, created?.id].sort(),
    );
  });

  it("suggests by Tailscale address, then by address in the LAN, then by name", async () => {
    const vpn = await createNetwork("VPN", "vpn", ["100.64.0.0/10"]);
    const internet = (await networksNow()).find((n) => n.kind === "internet")?.id as string;
    const byTailscale = await createDevice("one", [V4], vpn);
    const byLan = await createDevice("two", ["192.0.2.6"]);
    const byName = await createDevice("three", ["192.0.2.7"]);
    await createDevice("router", ["203.0.113.1"], internet);
    fake.tailscale = [
      node("n1", "two", [V4], ["192.0.2.6"]),
      node("n2", "three", ["100.64.0.6"], ["203.0.113.1", "192.0.2.6"]),
      node("n3", "three", ["100.64.0.7"], ["203.0.113.1", "192.0.2.6", "192.0.2.7"]),
      node("n4", "stranger", ["100.64.0.8"], ["203.0.113.1"]),
    ];
    await addSource(source);
    const suggestions = await json<{ objects: { addresses: string[]; suggestion: string }[] }>(
      await world.owner.get(`${base}/source-objects`),
    );
    const suggestedFor = (address: string) =>
      suggestions.objects.find((o) => o.addresses.includes(address))?.suggestion;
    expect(suggestedFor(V4)).toBe(byTailscale);
    expect(suggestedFor("100.64.0.6")).toBe(byLan);
    expect(suggestedFor("100.64.0.7")).toBe(byName);
    // The public address of the home is the router's, but everybody's endpoint.
    expect(suggestedFor("100.64.0.8")).toBeNull();
  });

  it("never changes the status of a device", async () => {
    fake.tailscale = [node("n1", "nas", [V4])];
    const nas = await createDevice("nas", ["192.0.2.5"]);
    const before = await statusOf(nas);
    const id = await addSource(source);
    await assign("nas", nas);
    expect(await statusOf(nas)).toBe(before);
    fake.tailscale = [];
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect((await objects())[0]?.gone).toBe(true);
    expect(await statusOf(nas)).toBe(before);
    down = true;
    await world.owner.post(`${base}/sources/${id}/sync`);
    expect(await statusOf(nas)).toBe(before);
    expect((await inventory()).devices.find((d) => d.id === nas)?.problems).toEqual([]);
  });

  it("creates a device without guessing what it is", async () => {
    fake.tailscale = [node("n1", "phone", [V4])];
    await addSource(source);
    const { device } = await createAll();
    expect(device("phone")).toMatchObject({ form: "physical", roles: [] });
  });

  it("asks for a client, and sends it nowhere else", async () => {
    fake.tailscale = [];
    const { username: _, ...anonymous } = source;
    expect((await world.owner.post(`${base}/sources`, anonymous)).status).toBe(400);
    await addSource({ ...source, url: "https://evil.example.org" });
    const { sources } = await json<{ sources: { url: string }[] }>(
      await world.owner.get(`${base}/sources`),
    );
    expect(sources[0]?.url).toBe("https://api.tailscale.com");
  });
});
