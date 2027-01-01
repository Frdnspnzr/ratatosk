/** Reading sources and keeping what they say: once a minute, after saving and on request. */
import { isIpv6, METRICS, type ReadObject, reachable, type SourceNic } from "@ratatosk/core";
import { asc, eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { devices, sourceObjects, sources, storages } from "../db/schema.ts";
import { type Reading, SourceError } from "../integrations/common.ts";
import { changeWorkspace } from "../lib/domain.ts";
import { dependencyGraph } from "../lib/graph.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { refreshStatuses } from "../monitoring/status.ts";
import type { Tx } from "../workspaces/create.ts";
import { readSource, type SourceConnector } from "./connect.ts";
import { applyInterfaces } from "./interfaces.ts";
import { recordSamples, type Sample } from "./metrics.ts";
import {
  assignedTo,
  chosenSource,
  deliveredAttachment,
  deliveredNodeOf,
  deliveredPlacement,
  loadObjects,
  loadSettings,
} from "./objects.ts";

export interface SyncDeps {
  db: Database;
  connector: SourceConnector;
  secrets: SecretBox;
  now: () => Date;
}

/** Writes onto devices and storages what sources say about where they are. */
export async function applyPlacement(tx: Tx, workspaceId: string) {
  const objects = await loadObjects(tx, workspaceId);
  const rows = await tx.select().from(devices).where(eq(devices.workspaceId, workspaceId));
  for (const device of rows) {
    const node = deliveredNodeOf(device.id, objects);
    if (node && device.roles.includes("server") && device.nodeOfId !== node.clusterId) {
      // Not if the server itself runs on that cluster.
      const graph = await dependencyGraph(tx, workspaceId);
      if (reachable(device.id, (id) => graph.get(id) ?? []).has(node.clusterId)) continue;
      await tx.update(devices).set({ nodeOfId: node.clusterId }).where(eq(devices.id, device.id));
    }
  }
  for (const device of rows) {
    const placement = device.form === "virtual" ? deliveredPlacement(device.id, objects) : null;
    if (!placement) continue;
    const { source: _, ...values } = placement;
    if (
      device.runsOnDeviceId === values.runsOnDeviceId &&
      device.runsOnClusterId === values.runsOnClusterId &&
      device.currentNodeId === values.currentNodeId
    ) {
      continue;
    }
    // Nothing may end up depending on itself, however the objects were assigned.
    const graph = await dependencyGraph(tx, workspaceId);
    const target = values.runsOnDeviceId ?? values.runsOnClusterId;
    if (!target || reachable(target, (id) => graph.get(id) ?? []).has(device.id)) continue;
    await tx.update(devices).set(values).where(eq(devices.id, device.id));
  }
  const attached = await tx.select().from(storages).where(eq(storages.workspaceId, workspaceId));
  for (const storage of attached) {
    const delivered = deliveredAttachment(storage.id, objects);
    if (!delivered || (storage.deviceId === delivered.deviceId && !storage.clusterId)) continue;
    await tx
      .update(storages)
      .set({
        deviceId: delivered.deviceId,
        clusterId: null,
        ...(delivered.deviceId && { locationId: null }),
      })
      .where(eq(storages.id, storage.id));
  }
}

/** The network cards of an object; addresses that couldn't be asked this time stay as they were. */
const mergeNics = (nics: readonly SourceNic[], before: readonly SourceNic[] = []): SourceNic[] =>
  nics.map(({ incomplete, ...nic }) => {
    if (!incomplete) return nic;
    const known = before.find((b) => b.mac === nic.mac && b.name === nic.name)?.addresses ?? [];
    const missing = known.filter((a) => !nic.addresses.some((b) => isIpv6(a) === isIpv6(b)));
    return { ...nic, addresses: [...nic.addresses, ...missing] };
  });

async function storeObjects(
  tx: Tx,
  source: { id: string; workspaceId: string },
  read: readonly ReadObject[],
  now: Date,
) {
  const known = await tx.select().from(sourceObjects).where(eq(sourceObjects.sourceId, source.id));
  const byId = new Map(known.map((row) => [row.externalId, row]));
  for (const { externalId, partial, data: found, ...object } of read) {
    const before = byId.get(externalId);
    const data = found.nics ? { ...found, nics: mergeNics(found.nics, before?.data.nics) } : found;
    byId.delete(externalId);
    const seen = { ...object, lastSeenAt: now, goneAt: null };
    if (before) {
      // What couldn't be asked this time stays as it was.
      const merged = partial ? { ...data, nics: data.nics ?? before.data.nics ?? [] } : data;
      await tx
        .update(sourceObjects)
        .set({ ...seen, data: merged })
        .where(eq(sourceObjects.id, before.id));
    } else {
      await tx.insert(sourceObjects).values({
        ...seen,
        data,
        externalId,
        sourceId: source.id,
        workspaceId: source.workspaceId,
        firstSeenAt: now,
      });
    }
  }
  for (const row of byId.values()) {
    if (!row.goneAt) {
      await tx.update(sourceObjects).set({ goneAt: now }).where(eq(sourceObjects.id, row.id));
    }
  }
}

async function measure(tx: Tx, workspaceId: string, sourceId: string, now: Date) {
  const objects = await loadObjects(tx, workspaceId);
  const settings = await loadSettings(tx, workspaceId);
  const samples: Sample[] = [];
  const deviceIds = new Set(
    objects.flatMap((o) => (o.sourceId === sourceId && o.deviceId ? o.deviceId : [])),
  );
  for (const deviceId of deviceIds) {
    for (const metric of METRICS) {
      const setting = settings.find((s) => s.deviceId === deviceId && s.metric === metric);
      const object = chosenSource(assignedTo(objects, deviceId), metric, setting, now);
      const value = object?.data.metrics?.[metric];
      if (object?.sourceId !== sourceId || object.goneAt || value === undefined) continue;
      samples.push({ workspaceId, deviceId, metric, at: now, value });
    }
  }
  await recordSamples(tx, samples);
}

/** Keeps what one read brought: the objects, or why there are none. */
export async function recordReading(
  tx: Tx,
  source: { id: string; workspaceId: string },
  reading: Reading | { error: string },
  now: Date,
) {
  if ("error" in reading) {
    await tx.update(sources).set({ error: reading.error }).where(eq(sources.id, source.id));
    return;
  }
  await storeObjects(tx, source, reading.objects, now);
  await tx
    .update(sources)
    .set({
      error: "",
      warnings: reading.warnings,
      dhcpRanges: reading.dhcpRanges ?? [],
      lastSuccessAt: now,
    })
    .where(eq(sources.id, source.id));
  await applyPlacement(tx, source.workspaceId);
  await applyInterfaces(tx, source.workspaceId);
  await measure(tx, source.workspaceId, source.id, now);
}

export async function syncSource({ db, connector, secrets, now }: SyncDeps, sourceId: string) {
  const [source] = await db.select().from(sources).where(eq(sources.id, sourceId));
  if (!source) return;
  let reading: Reading | { error: string };
  try {
    let secret: string;
    try {
      secret = secrets.open(source.secret);
    } catch {
      throw new SourceError("The stored credential can't be read. Enter it again.");
    }
    reading = await readSource(connector, { ...source, secret });
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    reading = { error: error.message };
  }
  await changeWorkspace(db, source.workspaceId, async (tx) => {
    // Removed or changed while it was read: what was read is about something else.
    const [current] = await tx.select().from(sources).where(eq(sources.id, sourceId));
    const changed = (["url", "username", "secret", "fingerprint"] as const).some(
      (key) => current?.[key] !== source[key],
    );
    if (current && !changed) await recordReading(tx, current, reading, now());
  });
  await refreshStatuses(db, source.workspaceId, now());
}

/** Every source, side by side: one that hangs doesn't delay the others. */
export async function syncAll(deps: SyncDeps, onError: (error: unknown) => void) {
  const rows = await deps.db.select({ id: sources.id }).from(sources).orderBy(asc(sources.id));
  await Promise.all(rows.map(({ id }) => syncSource(deps, id).catch(onError)));
}
