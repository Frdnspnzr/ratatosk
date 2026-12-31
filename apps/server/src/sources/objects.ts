/**
 * What follows from the objects of sources: what is delivered about a device, its status, its
 * metrics and the addresses of leases. Delivered values are computed from the objects wherever
 * possible, so nothing a person entered is ever overwritten by a source forgetting it.
 */
import {
  type CheckState,
  DEFAULT_THRESHOLDS,
  inRanges,
  isIpv6,
  isSourceStale,
  METRICS,
  type Metric,
  type NetworkKind,
  type ShownAddress,
  type SourceNic,
  type StorageLimits,
  thresholdState,
  usageState,
  usedPercent,
} from "@ratatosk/core";
import { asc, eq } from "drizzle-orm";
import { interfaces, metricSettings, networks, sourceObjects, sources } from "../db/schema.ts";
import type { Tx } from "../workspaces/create.ts";

export type ObjectRow = typeof sourceObjects.$inferSelect;
export type SettingRow = typeof metricSettings.$inferSelect;
export interface SourceObject extends ObjectRow {
  source: { name: string; error: string; lastSuccessAt: Date | null };
}

/** Every object of the workspace with its source, oldest first. */
export async function loadObjects(tx: Tx, workspaceId: string): Promise<SourceObject[]> {
  const rows = await tx
    .select({
      object: sourceObjects,
      source: {
        name: sources.name,
        error: sources.error,
        lastSuccessAt: sources.lastSuccessAt,
      },
    })
    .from(sourceObjects)
    .innerJoin(sources, eq(sources.id, sourceObjects.sourceId))
    .where(eq(sourceObjects.workspaceId, workspaceId))
    .orderBy(asc(sourceObjects.firstSeenAt), asc(sourceObjects.id));
  return rows.map(({ object, source }) => ({ ...object, source }));
}

export const loadSettings = (tx: Tx, workspaceId: string) =>
  tx.select().from(metricSettings).where(eq(metricSettings.workspaceId, workspaceId));

/** Whether what the object says still counts. */
export const isCurrent = (object: SourceObject, now: Date) =>
  !object.goneAt && !object.source.error && !isSourceStale(object.source.lastSuccessAt, now);

/** The objects assigned to a device, a storage or a service. */
export const assignedTo = (objects: readonly SourceObject[], id: string) =>
  objects.filter(
    (object) => object.deviceId === id || object.storageId === id || object.serviceId === id,
  );

const delivers = (object: SourceObject, metric: Metric) =>
  object.data.metrics?.[metric] !== undefined || object.data.unavailable?.[metric] !== undefined;

/**
 * The one source of a metric: the user's choice, else the first object that has a value now, else
 * the first that could have one.
 */
export function chosenSource(
  own: readonly SourceObject[],
  metric: Metric,
  setting: SettingRow | undefined,
  now: Date,
): SourceObject | undefined {
  const candidates = own.filter((object) => delivers(object, metric));
  return (
    candidates.find((object) => object.id === setting?.sourceObjectId) ??
    candidates.find((o) => isCurrent(o, now) && o.data.metrics?.[metric] !== undefined) ??
    candidates[0]
  );
}

export const candidatesFor = (own: readonly SourceObject[], metric: Metric) =>
  own.filter((object) => delivers(object, metric));

export const thresholdsOf = (metric: Metric, setting: SettingRow | undefined) =>
  setting ? { warnAt: setting.warnAt, downAt: setting.downAt } : DEFAULT_THRESHOLDS[metric];

const METRIC_NAMES: Record<Metric, string> = {
  cpu: "CPU",
  memory: "Memory",
  disk: "Disk",
  network_in: "Network in",
  network_out: "Network out",
};

export interface Finding {
  state: CheckState;
  message: string;
}

/** What a source says about one object, like the answer of a check. */
function stateFinding(object: SourceObject, now: Date): Finding {
  const name = object.source.name;
  if (object.goneAt) return { state: "unknown", message: `${name} no longer has it` };
  if (!isCurrent(object, now)) return { state: "unknown", message: `${name} can't be read` };
  if (object.kind === "healthcheck") {
    if (object.state === "up") return { state: "ok", message: "" };
    if (object.state === "late") {
      return { state: "warning", message: `${object.name} is late, says ${name}` };
    }
    if (object.state === "down") {
      return { state: "down", message: `${object.name} is down, says ${name}` };
    }
    return { state: "unknown", message: `${name} can't tell about ${object.name}` };
  }
  if (object.state === "up") return { state: "ok", message: "" };
  if (object.state === "down") return { state: "down", message: `Not running, says ${name}` };
  return { state: "unknown", message: `${name} can't tell` };
}

/** What the checks of a source say about a service. */
export const serviceFindings = (
  serviceId: string,
  objects: readonly SourceObject[],
  now: Date,
): Finding[] => assignedTo(objects, serviceId).map((object) => stateFinding(object, now));

export interface DeliveredStorage {
  sourceName: string;
  /** Null where the source doesn't say, or can't be read. */
  capacityBytes: number | null;
  usedBytes: number | null;
}

/** Size and usage of a storage as its source says them; the capacity stays when it can't be read. */
export function deliveredStorage(
  storageId: string,
  objects: readonly SourceObject[],
  now: Date,
): DeliveredStorage | null {
  const own = assignedTo(objects, storageId);
  const object = own.find((o) => isCurrent(o, now)) ?? own[0];
  if (!object) return null;
  return {
    sourceName: object.source.name,
    capacityBytes: object.data.capacityBytes ?? null,
    usedBytes: isCurrent(object, now) ? (object.data.usedBytes ?? null) : null,
  };
}

export function storageFindings(
  storage: StorageLimits & { id: string },
  objects: readonly SourceObject[],
  now: Date,
): Finding[] {
  const found = assignedTo(objects, storage.id).map((object) => stateFinding(object, now));
  const delivered = deliveredStorage(storage.id, objects, now);
  if (!delivered) return found;
  const limits = { ...storage, capacityBytes: delivered.capacityBytes ?? storage.capacityBytes };
  const state = usageState(delivered.usedBytes, limits);
  if (state === "warning") {
    const message = limits.capacityBytes
      ? `${Math.round(usedPercent(delivered.usedBytes as number, limits.capacityBytes))} % used`
      : "Above its warning limit";
    found.push({ state, message });
  }
  return found;
}

/** What sources say about whether a device is fine, like the answers of its checks. */
export function findings(
  deviceId: string,
  objects: readonly SourceObject[],
  settings: readonly SettingRow[],
  now: Date,
): Finding[] {
  const own = assignedTo(objects, deviceId);
  const found = own.map((object) => stateFinding(object, now));
  for (const metric of METRICS) {
    const setting = settings.find((s) => s.deviceId === deviceId && s.metric === metric);
    const object = chosenSource(own, metric, setting, now);
    const value = object?.data.metrics?.[metric];
    if (!object || value === undefined || !isCurrent(object, now)) continue;
    const state = thresholdState(value, thresholdsOf(metric, setting));
    if (state === "ok") continue;
    found.push({ state, message: `${METRIC_NAMES[metric]} ${Math.round(value)} % used` });
  }
  return found;
}

interface AddressedInterface {
  deviceId: string;
  mac: string | null;
  addresses: readonly ShownAddress[];
}

/** Whether a network card a source sees in a device is this interface of it. */
const isSameCard = (nic: SourceNic, entry: AddressedInterface, kind: NetworkKind | undefined) =>
  nic.mac
    ? nic.mac === entry.mac
    : (nic.internet && kind === "internet") ||
      entry.addresses.some((a) => nic.addresses.includes(a.address));

/**
 * The addresses of an interface with what sources say about it. Leases count for its MAC address, as
 * far as they are in the network; a gone one shows only while no current one replaces it. The IPv6
 * addresses come from the objects assigned to its device, whatever the network's ranges: the prefix
 * of an internet connection changes (ADR 0114).
 */
export function shownAddresses(
  entry: AddressedInterface,
  network: { kind: NetworkKind; ranges: readonly string[] } | undefined,
  objects: readonly SourceObject[],
): ShownAddress[] {
  const shown: ShownAddress[] = entry.addresses.map((a) => ({ ...a }));
  const leases = objects.filter(
    (o) => o.data.lease && o.data.lease.mac === entry.mac && !o.ignored,
  );
  for (const object of [...leases].sort((a, b) => Number(!!a.goneAt) - Number(!!b.goneAt))) {
    const lease = object.data.lease as NonNullable<typeof object.data.lease>;
    if (!inRanges(lease.address, network?.ranges ?? [])) continue;
    const same = shown.find((a) => a.address === lease.address);
    if (same) {
      same.source ??= object.source.name;
    } else if (!object.goneAt || !shown.some((a) => a.delivered)) {
      shown.push({
        address: lease.address,
        method: lease.static ? "static" : "dhcp",
        source: object.source.name,
        delivered: true,
        ...(object.goneAt && { gone: true }),
      });
    }
  }
  for (const object of assignedTo(objects, entry.deviceId)) {
    if (object.goneAt) continue;
    const cards = (object.data.nics ?? []).filter((nic) => isSameCard(nic, entry, network?.kind));
    for (const address of cards.flatMap((nic) => nic.addresses).filter(isIpv6)) {
      const same = shown.find((a) => a.address === address);
      if (same) same.source ??= object.source.name;
      else shown.push({ address, method: null, source: object.source.name, delivered: true });
    }
  }
  return shown;
}

/** The workspace's interfaces with the addresses they have now, for checks to take targets from. */
export async function loadTargets(tx: Tx, workspaceId: string) {
  const objects = await loadObjects(tx, workspaceId);
  const rows = await tx
    .select({ entry: interfaces, network: networks })
    .from(interfaces)
    .innerJoin(networks, eq(networks.id, interfaces.networkId))
    .where(eq(interfaces.workspaceId, workspaceId));
  return rows.map(({ entry, network }) => ({
    ...entry,
    addresses: shownAddresses(entry, network, objects).filter((a) => !a.gone),
  }));
}

/** The hostname a lease knows for each MAC address. */
export const leaseHostnames = (objects: readonly SourceObject[]) =>
  new Map(
    objects.flatMap((o) =>
      o.data.lease?.hostname && !o.goneAt ? [[o.data.lease.mac, o.data.lease.hostname]] : [],
    ),
  );

export interface Placement {
  runsOnDeviceId: string | null;
  runsOnClusterId: string | null;
  currentNodeId: string | null;
  source: string;
}

/** The cluster a source says this server is a node of. */
export function deliveredNodeOf(
  deviceId: string,
  objects: readonly SourceObject[],
): { clusterId: string; source: string } | null {
  for (const node of assignedTo(objects, deviceId)) {
    if (node.kind !== "node" || node.goneAt) continue;
    const cluster = objects.find(
      (o) => o.sourceId === node.sourceId && o.kind === "cluster" && !o.goneAt,
    );
    if (cluster?.clusterId) return { clusterId: cluster.clusterId, source: node.source.name };
  }
  return null;
}

/** Where a source says this virtual device runs, as far as that is assigned. */
export function deliveredPlacement(
  deviceId: string,
  objects: readonly SourceObject[],
): Placement | null {
  for (const guest of assignedTo(objects, deviceId)) {
    if ((guest.kind !== "vm" && guest.kind !== "container") || guest.goneAt) continue;
    const siblings = objects.filter((o) => o.sourceId === guest.sourceId && !o.goneAt);
    const node = siblings.find((o) => o.kind === "node" && o.name === guest.data.node);
    const host = node?.deviceId && node.deviceId !== deviceId ? node.deviceId : null;
    const cluster = siblings.find((o) => o.kind === "cluster");
    const source = guest.source.name;
    if (cluster) {
      if (!cluster.clusterId) continue;
      const isNode = host && deliveredNodeOf(host, objects)?.clusterId === cluster.clusterId;
      return {
        runsOnDeviceId: null,
        runsOnClusterId: cluster.clusterId,
        currentNodeId: isNode ? host : null,
        source,
      };
    }
    if (host) {
      return { runsOnDeviceId: host, runsOnClusterId: null, currentNodeId: null, source };
    }
  }
  return null;
}

/**
 * The device a source says a volume is attached to; `null` for none. `undefined` when no source
 * says, or the server isn't assigned to a device.
 */
export function deliveredAttachment(
  storageId: string,
  objects: readonly SourceObject[],
): { deviceId: string | null; source: string } | undefined {
  for (const volume of assignedTo(objects, storageId)) {
    const server = volume.data.server;
    if (volume.kind !== "volume" || volume.goneAt || server === undefined) continue;
    const source = volume.source.name;
    if (server === null) return { deviceId: null, source };
    const found = objects.find((o) => o.sourceId === volume.sourceId && o.externalId === server);
    if (found?.deviceId) return { deviceId: found.deviceId, source };
  }
  return undefined;
}
