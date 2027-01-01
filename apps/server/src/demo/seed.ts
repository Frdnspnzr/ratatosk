/**
 * Loads the demo data set (dataset.ts) into an empty instance. Everything goes through the API,
 * so the data obeys the same rules as data a person enters. Only what the API cannot do (e.g.
 * state an import or a background job would leave) is written directly through `db`.
 */
import {
  FAILURES_UNTIL_DOWN,
  INTERNET_NETWORK_NAME,
  METRICS,
  SINGLE_PERSON_MODE,
} from "@ratatosk/core";
import { eq } from "drizzle-orm";
import { recordResults } from "../checks/probe.ts";
import type { Database } from "../db/client.ts";
import {
  checks,
  metricHours,
  metricSamples,
  notificationChannels,
  probes,
  scans,
  sourceObjects,
} from "../db/schema.ts";
import { recordScan } from "../discovery/scans.ts";
import { refreshStatuses } from "../monitoring/status.ts";
import { type DemoDataset, type DemoWorkspace, demoAnswer } from "./dataset.ts";

/** What the seed needs from a client: requests to `/api/…` with a session. */
export interface ApiClient {
  request(method: string, path: string, body?: unknown): Promise<Response>;
}

interface FetchApp {
  request(
    input: string,
    init: RequestInit,
    env: { incoming: { socket: { remoteAddress: string } } },
  ): Response | Promise<Response>;
}

/** A browser-like client with a cookie jar that talks to the app in-process (no HTTP server). */
export class InProcessClient implements ApiClient {
  readonly #app: FetchApp;
  readonly #origin: string;
  readonly #cookies = new Map<string, string>();

  constructor(app: FetchApp, appUrl: string) {
    this.#app = app;
    this.#origin = new URL(appUrl).origin;
  }

  async request(method: string, path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = { origin: this.#origin };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.#cookies.size > 0) {
      headers.cookie = [...this.#cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    const res = await this.#app.request(
      `/api${path}`,
      { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) },
      { incoming: { socket: { remoteAddress: "127.0.0.1" } } },
    );
    for (const line of res.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const eq = pair.indexOf("=");
      const value = pair.slice(eq + 1);
      if (value === "") this.#cookies.delete(pair.slice(0, eq));
      else this.#cookies.set(pair.slice(0, eq), value);
    }
    return res;
  }
}

async function call<T = Record<string, unknown>>(
  client: ApiClient,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await client.request(method, path, body);
  if (!res.ok) {
    throw new Error(
      `demo seed: ${method} ${path} → ${res.status} ${await res.text()}\n${JSON.stringify(body)}`,
    );
  }
  return (await res.json()) as T;
}

export interface SeedSummary {
  workspaces: number;
}

export async function seedDemo({
  setupToken,
  db,
  client,
  dataset,
  log = () => {},
  singlePerson = SINGLE_PERSON_MODE,
}: {
  setupToken: string;
  db: Database;
  /** A fresh, logged-out client per call (owner, partner). */
  client: () => ApiClient;
  dataset: DemoDataset;
  today: string;
  log?: (message: string) => void;
  /** Single-person mode: only the owner and the main workspace (docs/platform.md). */
  singlePerson?: boolean;
}): Promise<SeedSummary> {
  const owner = client();
  await call(owner, "POST", "/auth/sign-up/email", { ...dataset.owner, setupToken });

  if (singlePerson) {
    // The account's workspace exists as soon as the app asks for it; the demo names it.
    const me = await call<{ workspaces: { id: string }[] }>(owner, "GET", "/me");
    const own = me.workspaces[0];
    if (!own) throw new Error("demo seed: no workspace in single-person mode");
    await call(owner, "PATCH", `/workspaces/${own.id}`, { name: dataset.main.name });
    await seedWorkspace({ client: owner, id: own.id, workspace: dataset.main, log });
    await seedScan({ db, client: owner, id: own.id, dataset });
    await seedResults({ db, id: own.id, dataset });
    await seedSources({ db, client: owner, id: own.id, dataset });
    await seedDomains({ client: owner, id: own.id, dataset });
    await seedChannels({ db, client: owner, id: own.id, dataset });
    return { workspaces: 1 };
  }

  const main = await createWorkspace(owner, dataset.main);
  await seedWorkspace({ client: owner, id: main.id, workspace: dataset.main, log });
  await seedScan({ db, client: owner, id: main.id, dataset });
  await seedResults({ db, id: main.id, dataset });
  await seedSources({ db, client: owner, id: main.id, dataset });
  await seedDomains({ client: owner, id: main.id, dataset });
  await seedChannels({ db, client: owner, id: main.id, dataset });
  const second = await createWorkspace(owner, dataset.second);
  await seedWorkspace({ client: owner, id: second.id, workspace: dataset.second, log });

  const invite = await call<{ url: string }>(owner, "POST", `/workspaces/${main.id}/invitations`, {
    role: "editor",
  });
  await call(client(), "POST", `/invitations/${invite.url.split("/").pop()}/sign-up`, {
    ...dataset.partner,
  });
  await call(owner, "POST", `/workspaces/${main.id}/invitations`, dataset.invitation);

  return { workspaces: 2 };
}

function createWorkspace(client: ApiClient, workspace: DemoWorkspace): Promise<{ id: string }> {
  return call<{ id: string }>(client, "POST", "/workspaces", { name: workspace.name });
}

/** Loads the app's domain data into one workspace (`id`). */
async function seedWorkspace({
  client,
  id,
  workspace,
  log,
}: {
  client: ApiClient;
  id: string;
  workspace: DemoWorkspace;
  log: (message: string) => void;
}): Promise<void> {
  log(`workspace ${workspace.name}`);
  const base = `/workspaces/${id}`;
  const create = async (path: string, body: unknown) =>
    (await call<{ id: string }>(client, "POST", `${base}/${path}`, body)).id;
  const inventory = await call<{
    locations: { id: string; name: string }[];
    networks: { id: string; name: string }[];
  }>(client, "GET", `${base}/inventory`);
  const locations = new Map(inventory.locations.map((l) => [l.name, l.id]));
  const networks = new Map(inventory.networks.map((n) => [n.name, n.id]));
  const hardware = new Map<string, string>();
  if (!networks.has(INTERNET_NETWORK_NAME)) throw new Error("demo seed: the internet is missing");

  for (const name of workspace.locations) locations.set(name, await create("locations", { name }));
  for (const network of workspace.networks) {
    networks.set(network.name, await create("networks", network));
  }
  for (const { key, location, ...item } of workspace.hardware) {
    const body = { ...item, locationId: locations.get(location) };
    hardware.set(key, await create("hardware", body));
  }
  const devices = new Map<string, string>();
  const wifis = new Map<string, string>();
  const clusters = new Map<string, string>();
  // Virtual devices last: their cluster needs its nodes first.
  const virtualLast = [...workspace.devices].sort(
    (a, b) => Number(a.form === "virtual") - Number(b.form === "virtual"),
  );
  // Access points come later, but interfaces join a Wi-Fi as they are created.
  for (const { ssid, network } of workspace.wifis) {
    wifis.set(ssid, await create("wifis", { ssid, networkId: networks.get(network) }));
  }
  for (const {
    interfaces,
    location,
    hardware: key,
    cluster,
    currentNode,
    ...device
  } of virtualLast) {
    const wanted = workspace.clusters.find((c) => c.name === cluster);
    if (wanted && !clusters.has(wanted.name)) {
      const nodeIds = wanted.nodes.map((node) => devices.get(node));
      clusters.set(wanted.name, await create("clusters", { name: wanted.name, nodeIds }));
    }
    const deviceId = await create("devices", {
      ...device,
      runsOnClusterId: cluster ? clusters.get(cluster) : null,
      currentNodeId: currentNode ? devices.get(currentNode) : null,
      locationId: locations.get(location),
      hardwareId: key ? hardware.get(key) : null,
    });
    for (const { network, wifi, addresses, ...entry } of interfaces) {
      await create(`devices/${deviceId}/interfaces`, {
        ...entry,
        wifiId: wifi ? wifis.get(wifi) : null,
        networkId: networks.get(network),
        addresses: addresses.map(([address, method]) => ({ address, method })),
      });
    }
    devices.set(device.name, deviceId);
  }
  for (const { ssid, network, accessPoints } of workspace.wifis) {
    const res = await client.request("PUT", `${base}/wifis/${wifis.get(ssid)}`, {
      ssid,
      networkId: networks.get(network),
      accessPointIds: accessPoints.map((name) => devices.get(name)),
    });
    if (!res.ok) throw new Error(`demo seed: access points → ${res.status} ${await res.text()}`);
  }
  const points = new Map<string, string>();
  for (const { location, ...point } of workspace.connectionPoints) {
    const body = { ...point, locationId: locations.get(location) };
    points.set(point.name, await create("connection-points", body));
  }
  const end = (name: string) => {
    const point = points.get(name);
    return point ? { type: "point", id: point } : { type: "device", id: devices.get(name) };
  };
  for (const { a, b, kind = "cable", hardware: key, ...cable } of workspace.connections) {
    await create("connections", {
      ...cable,
      kind,
      a: end(a),
      b: end(b),
      hardwareId: key ? hardware.get(key) : null,
    });
  }
  const services = new Map<string, string>();
  for (const { name, host, parent, managedBy, urls = [] } of workspace.services) {
    const body = {
      name,
      hostId: host ? devices.get(host) : null,
      parentId: parent ? services.get(parent) : null,
      managedById: managedBy ? services.get(managedBy) : null,
      urls,
    };
    services.set(name, await create("services", body));
  }
  for (const {
    name,
    kind,
    device,
    cluster,
    location,
    capacity,
    usedBy = [],
  } of workspace.storages) {
    await create("storages", {
      name,
      kind,
      deviceId: device ? devices.get(device) : null,
      clusterId: cluster ? clusters.get(cluster) : null,
      locationId: location ? locations.get(location) : null,
      capacityBytes: capacity ? capacity * 1024 ** 3 : null,
      serviceIds: usedBy.map((service) => services.get(service)),
    });
  }
  for (const { device, service, config } of workspace.checks) {
    await create("checks", {
      deviceId: device ? devices.get(device) : null,
      serviceId: service ? services.get(service) : null,
      config,
    });
  }
}

/** The channels, set up through the API, with a message that "got through" a while ago. */
async function seedChannels({
  db,
  client,
  id,
  dataset,
}: {
  db: Database;
  client: ApiClient;
  id: string;
  dataset: DemoDataset;
}) {
  for (const channel of dataset.channels) {
    await call(client, "POST", `/workspaces/${id}/notifications/channels`, channel);
  }
  await db
    .update(notificationChannels)
    .set({ lastSuccessAt: new Date(Date.now() - 3 * 3_600_000) })
    .where(eq(notificationChannels.workspaceId, id));
}

async function seedDomains({
  client,
  id,
  dataset,
}: {
  client: ApiClient;
  id: string;
  dataset: DemoDataset;
}) {
  const base = `/workspaces/${id}`;
  const { services, devices } = await call<{
    services: { id: string; name: string }[];
    devices: { id: string; name: string }[];
  }>(client, "GET", `${base}/inventory`);
  const idOf = (things: { id: string; name: string }[], name: string) =>
    things.find((thing) => thing.name === name)?.id;
  for (const { expects, ...domain } of dataset.domains) {
    const expectation =
      "service" in expects
        ? { type: "service", serviceId: idOf(services, expects.service) }
        : "device" in expects
          ? { type: "device", deviceId: idOf(devices, expects.device) }
          : "cname" in expects
            ? { type: "cname", ...expects }
            : { type: "addresses", ...expects };
    await call(client, "POST", `${base}/domains`, { ...domain, expectation });
  }
}

/**
 * The sources, set up through the API (their answers come from the app's connector), what is
 * obvious assigned, and the history a week and a year of reading would have left.
 */
async function seedSources({
  db,
  client,
  id,
  dataset,
}: {
  db: Database;
  client: ApiClient;
  id: string;
  dataset: DemoDataset;
}) {
  const base = `/workspaces/${id}`;
  for (const source of dataset.sources) await call(client, "POST", `${base}/sources`, source);
  const { objects } = await call<{ objects: { id: string; suggestion: string | null }[] }>(
    client,
    "GET",
    `${base}/source-objects`,
  );
  const assignments = objects.flatMap((o) =>
    o.suggestion ? { id: o.id, targetId: o.suggestion } : [],
  );
  const res = await client.request("POST", `${base}/source-objects/assign`, { assignments });
  if (!res.ok) throw new Error(`demo seed: assigning → ${res.status} ${await res.text()}`);

  const assigned = (await db.select().from(sourceObjects).where(eq(sourceObjects.workspaceId, id)))
    .flatMap((object) => (object.deviceId ? { ...object, deviceId: object.deviceId } : []))
    .sort((a, b) => a.name.localeCompare(b.name));
  const now = Date.now();
  const hour = 3_600_000;
  for (const [n, object] of assigned.entries()) {
    for (const [m, metric] of METRICS.entries()) {
      const value = object.data.metrics?.[metric];
      if (value === undefined) continue;
      // A daily rhythm around today's value, the same on every run.
      const at = (time: number) => {
        // Traffic rises and falls by a share of itself; the rest are percentages.
        const rate = metric.startsWith("network");
        const swing = metric === "disk" ? 1 : metric === "cpu" ? 12 : rate ? value : 6;
        const growth = metric === "disk" ? ((time - now) / (365 * 24 * hour)) * 25 : 0;
        const wave = Math.sin((time / (24 * hour)) * 2 * Math.PI + n) + Math.sin(time / hour + m);
        const next = Math.max(0, value + growth + (swing / 2) * wave);
        return rate ? next : Math.min(100, next);
      };
      const key = { workspaceId: id, deviceId: object.deviceId, metric };
      const raw = Array.from({ length: 144 }, (_, i) => {
        const time = now - (i + 1) * 600_000;
        return { ...key, at: new Date(time), value: at(time) };
      });
      // Every hour for eight days, then four a day: enough for the curve over a year.
      const thisHour = Math.floor(now / hour) * hour;
      const ages = [
        ...Array.from({ length: 8 * 24 }, (_, i) => i + 1),
        ...Array.from({ length: 357 * 4 }, (_, i) => 8 * 24 + (i + 1) * 6),
      ];
      const hours = ages.map((age) => {
        const time = thisHour - age * hour;
        const avg = at(time);
        const spread = metric === "disk" ? 0 : metric.startsWith("network") ? avg / 4 : 5;
        return {
          ...key,
          at: new Date(time),
          min: Math.max(0, avg - spread),
          avg,
          max: metric.startsWith("network") ? avg + spread : Math.min(100, avg + spread),
          samples: 60,
        };
      });
      await db.insert(metricSamples).values(raw).onConflictDoNothing();
      for (let i = 0; i < hours.length; i += 500) {
        await db
          .insert(metricHours)
          .values(hours.slice(i, i + 500))
          .onConflictDoNothing();
      }
    }
  }
}

/** Results as the probe would have sent them, often enough that a failure counts as down. */
async function seedResults({
  db,
  id,
  dataset,
}: {
  db: Database;
  id: string;
  dataset: DemoDataset;
}) {
  const now = new Date();
  await db.transaction(async (tx) => {
    const rows = await tx.select().from(checks).where(eq(checks.workspaceId, id));
    const results = rows.flatMap((row) => {
      const answer = demoAnswer(dataset, row.config);
      return answer ? [{ id: row.id, ...answer }] : [];
    });
    for (let i = 0; i < FAILURES_UNTIL_DOWN; i++) await recordResults(tx, id, results, now);
  });
  await refreshStatuses(db, id, now);
}

/** A finished scan: the probe's side of it has no session, so it is written directly. */
async function seedScan({
  db,
  client,
  id,
  dataset,
}: {
  db: Database;
  client: ApiClient;
  id: string;
  dataset: DemoDataset;
}): Promise<void> {
  const now = new Date();
  await db.transaction(async (tx) => {
    const [probe] = await tx
      .insert(probes)
      .values({
        ...dataset.probe,
        workspaceId: id,
        version: "demo",
        canScan: true,
        canCheck: true,
        connectedSince: now,
        lastSeenAt: now,
      })
      .returning({ id: probes.id });
    if (!probe) throw new Error("demo seed: no probe");
    const [scan] = await tx
      .insert(scans)
      .values({ workspaceId: id, probeId: probe.id, status: "running", ranges: ["192.0.2.0/24"] })
      .returning({ id: scans.id });
    if (!scan) throw new Error("demo seed: no scan");
    await recordScan(tx, {
      workspaceId: id,
      scanId: scan.id,
      probeName: dataset.probe.name,
      hosts: dataset.scan.hosts,
      now,
    });
  });
  const { hosts } = await call<{ hosts: { id: string; addresses: string[] }[] }>(
    client,
    "GET",
    `/workspaces/${id}/discovery`,
  );
  const hostIds = hosts
    .filter((host) => host.addresses.some((a) => dataset.scan.ignored.includes(a)))
    .map((host) => host.id);
  const res = await client.request("POST", `/workspaces/${id}/discovery/ignore`, {
    hostIds,
    ignored: true,
  });
  if (!res.ok) throw new Error(`demo seed: ignoring hosts → ${res.status}`);
}
