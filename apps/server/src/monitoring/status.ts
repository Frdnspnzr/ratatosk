/** The status of everything in a workspace (ADR 0104), and the history of its changes. */
import {
  type CheckState,
  computeStatuses,
  currentState,
  judgeDomain,
  type Status,
  type StatusThing,
  worstState,
} from "@ratatosk/core";
import { eq, inArray } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import {
  checks,
  clusters,
  devices,
  domains,
  interfaces,
  networks,
  serviceStorages,
  services,
  statusEvents,
  storages,
  thingStatuses,
  workspaces,
} from "../db/schema.ts";
import { expectedTarget } from "../domains/expect.ts";
import { changeWorkspace } from "../lib/domain.ts";
import {
  findings,
  loadObjects,
  loadSettings,
  serviceFindings,
  storageFindings,
} from "../sources/objects.ts";
import type { Tx } from "../workspaces/create.ts";

async function thingsOf(tx: Tx, workspaceId: string, now: Date) {
  const deviceRows = await tx.select().from(devices).where(eq(devices.workspaceId, workspaceId));
  const clusterRows = await tx.select().from(clusters).where(eq(clusters.workspaceId, workspaceId));
  const serviceRows = await tx.select().from(services).where(eq(services.workspaceId, workspaceId));
  const checkRows = await tx.select().from(checks).where(eq(checks.workspaceId, workspaceId));

  const storageRows = await tx.select().from(storages).where(eq(storages.workspaceId, workspaceId));
  const uses = await tx
    .select()
    .from(serviceStorages)
    .where(eq(serviceStorages.workspaceId, workspaceId));

  const states = new Map<string, CheckState[]>();
  // What the checks, sources and lookups say is wrong, for notifications.
  const reasons = new Map<string, string[]>();
  const explain = (id: string, found: readonly { state: CheckState; message: string }[]) => {
    const wrong = found.flatMap((f) => (f.state !== "ok" && f.message ? f.message : []));
    if (wrong.length > 0) reasons.set(id, [...(reasons.get(id) ?? []), ...wrong]);
  };
  for (const check of checkRows) {
    const target = (check.deviceId ?? check.serviceId ?? check.storageId) as string;
    const state = currentState({ ...check, state: check.state as CheckState | null }, now);
    states.set(target, [...(states.get(target) ?? []), state]);
    explain(target, [{ state, message: check.message }]);
  }
  const objects = await loadObjects(tx, workspaceId);
  const settings = await loadSettings(tx, workspaceId);
  for (const device of deviceRows) {
    // A device that is only a client is not monitored.
    if (device.roles.length === 1 && device.roles[0] === "client") continue;
    const list = findings(device.id, objects, settings, now);
    explain(device.id, list);
    const found = list.map((finding) => finding.state);
    if (found.length > 0) states.set(device.id, [...(states.get(device.id) ?? []), ...found]);
  }
  for (const service of serviceRows) {
    const list = serviceFindings(service.id, objects, now);
    explain(service.id, list);
    const found = list.map((finding) => finding.state);
    if (found.length > 0) states.set(service.id, [...(states.get(service.id) ?? []), ...found]);
  }
  for (const storage of storageRows) {
    const list = storageFindings(storage, objects, now);
    explain(storage.id, list);
    const found = list.map((finding) => finding.state);
    if (found.length > 0) states.set(storage.id, [...(states.get(storage.id) ?? []), ...found]);
  }
  const own = (id: string) => worstState(states.get(id) ?? []);
  const present = (...ids: (string | null)[]) => ids.filter((id): id is string => id !== null);

  const names = new Map<string, string>();
  const things: StatusThing[] = [];
  const add = (name: string, thing: StatusThing) => {
    names.set(thing.id, name);
    things.push(thing);
  };
  for (const device of deviceRows) {
    add(device.name, {
      id: device.id,
      kind: "device",
      own: own(device.id),
      paused: device.paused,
      dependsOn: present(device.runsOnDeviceId, device.runsOnClusterId),
    });
  }
  for (const cluster of clusterRows) {
    add(cluster.name, {
      id: cluster.id,
      kind: "cluster",
      own: null,
      paused: cluster.paused,
      dependsOn: [],
      nodes: deviceRows.filter((d) => d.nodeOfId === cluster.id).map((d) => d.id),
    });
  }
  // The same software often runs on several servers: name the one meant, as the app does.
  const label = (service: (typeof serviceRows)[number]) => {
    let root: typeof service | undefined = service;
    while (root?.parentId) {
      const { parentId }: typeof service = root;
      root = serviceRows.find((s) => s.id === parentId);
    }
    const host = deviceRows.find((d) => d.id === root?.hostId);
    return host ? `${service.name} (${host.name})` : service.name;
  };
  for (const service of serviceRows) {
    add(label(service), {
      id: service.id,
      kind: "service",
      own: own(service.id),
      paused: service.paused,
      dependsOn: [
        ...present(service.hostId, service.parentId),
        ...uses.filter((use) => use.serviceId === service.id).map((use) => use.storageId),
      ],
    });
  }
  for (const storage of storageRows) {
    add(storage.name, {
      id: storage.id,
      kind: "storage",
      own: own(storage.id),
      paused: storage.paused,
      dependsOn: present(storage.deviceId, storage.clusterId),
    });
  }
  const documented = {
    devices: deviceRows,
    services: serviceRows,
    interfaces: await tx.select().from(interfaces).where(eq(interfaces.workspaceId, workspaceId)),
    networks: await tx.select().from(networks).where(eq(networks.workspaceId, workspaceId)),
    objects,
  };
  for (const domain of await tx
    .select()
    .from(domains)
    .where(eq(domains.workspaceId, workspaceId))) {
    const judged = judgeDomain(expectedTarget(domain, documented), domain, now);
    explain(domain.id, [judged]);
    add(domain.name, {
      id: domain.id,
      kind: "domain",
      own: judged.state,
      paused: domain.paused,
      dependsOn: present(domain.serviceId, domain.deviceId),
    });
  }
  return { things, names, reasons };
}

/** Computes every status and stores what changed, inside a change of the workspace. */
async function storeStatuses(tx: Tx, workspaceId: string, now: Date) {
  const { things, names, reasons } = await thingsOf(tx, workspaceId, now);
  const computed = computeStatuses(things);
  const stored = await tx
    .select()
    .from(thingStatuses)
    .where(eq(thingStatuses.workspaceId, workspaceId));
  const before = new Map(stored.map((row) => [row.thingId, row]));
  const since = new Map<string, Date>();
  for (const [thingId, { status }] of computed) {
    const row = before.get(thingId);
    const from = (row?.status as Status | null | undefined) ?? null;
    since.set(thingId, from === status ? (row?.since ?? now) : now);
    if (from === status) continue;
    await tx.insert(statusEvents).values({
      workspaceId,
      thingId,
      thingName: names.get(thingId) ?? "",
      from,
      to: status,
      at: now,
    });
    await tx
      .insert(thingStatuses)
      .values({ workspaceId, thingId, status, since: now })
      .onConflictDoUpdate({ target: thingStatuses.thingId, set: { status, since: now } });
  }
  const gone = stored.filter((row) => !computed.has(row.thingId)).map((row) => row.thingId);
  if (gone.length > 0) {
    await tx.delete(thingStatuses).where(inArray(thingStatuses.thingId, gone));
  }
  return { things, names, reasons, computed, since };
}

/** Computes every status and stores what changed. */
export function refreshStatuses(db: Database, workspaceId: string, now: Date) {
  return changeWorkspace(db, workspaceId, async (tx) => {
    const { computed } = await storeStatuses(tx, workspaceId, now);
    return computed;
  });
}

export interface ThingDescription {
  kind: StatusThing["kind"];
  name: string;
  status: Status | null;
  since: Date;
  reason: string;
  /** Names of what is affected because of it. */
  affects: string[];
}

/** Everything with its status and what there is to say about it, computed and stored. */
export async function describeThings(tx: Tx, workspaceId: string, now: Date) {
  const { things, names, reasons, computed, since } = await storeStatuses(tx, workspaceId, now);
  const name = (id: string) => names.get(id) ?? "";
  const affected = [...computed].filter(([, thing]) => thing.status === "affected");
  return new Map<string, ThingDescription>(
    things.map((thing) => {
      const { status, causes } = computed.get(thing.id) ?? { status: null, causes: [] };
      // A cluster is broken because of its nodes; what they take down is what it affects.
      const sources = thing.kind === "cluster" ? causes : [thing.id];
      const reason =
        thing.kind === "cluster" && causes.length > 0
          ? `Nodes: ${causes.map(name).join(", ")}`
          : [...new Set(reasons.get(thing.id))].join(" · ");
      return [
        thing.id,
        {
          kind: thing.kind,
          name: name(thing.id),
          status,
          since: since.get(thing.id) ?? now,
          reason,
          affects: affected
            .filter(
              ([id, other]) => id !== thing.id && other.causes.some((c) => sources.includes(c)),
            )
            .map(([id]) => name(id))
            .sort((a, b) => a.localeCompare(b)),
        },
      ];
    }),
  );
}

/** Every workspace: what changes by time alone (a probe that is gone) gets noticed. */
export async function refreshAllStatuses(db: Database, now: Date) {
  for (const { id } of await db.select({ id: workspaces.id }).from(workspaces)) {
    await refreshStatuses(db, id, now);
  }
}
