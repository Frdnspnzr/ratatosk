/**
 * Loads the demo data set (dataset.ts) into an empty instance. Everything goes through the API,
 * so the data obeys the same rules as data a person enters. Only what the API cannot do (e.g.
 * state an import or a background job would leave) is written directly through `db`.
 */
import { INTERNET_NETWORK_NAME, SINGLE_PERSON_MODE } from "@ratatosk/core";
import type { Database } from "../db/client.ts";
import { probes, scans } from "../db/schema.ts";
import { recordScan } from "../discovery/scans.ts";
import type { DemoDataset, DemoWorkspace } from "./dataset.ts";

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
    return { workspaces: 1 };
  }

  const main = await createWorkspace(owner, dataset.main);
  await seedWorkspace({ client: owner, id: main.id, workspace: dataset.main, log });
  await seedScan({ db, client: owner, id: main.id, dataset });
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
  for (const { interfaces, location, hardware: key, ...device } of workspace.devices) {
    const deviceId = await create("devices", {
      ...device,
      locationId: locations.get(location),
      hardwareId: key ? hardware.get(key) : null,
    });
    for (const { network, addresses, ...entry } of interfaces) {
      await create(`devices/${deviceId}/interfaces`, {
        ...entry,
        networkId: networks.get(network),
        addresses: addresses.map(([address, method]) => ({ address, method })),
      });
    }
  }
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
