/** Sources, their objects and metrics (RAT-15, RAT-16): `/api/workspaces/:workspaceId/sources`. */
import {
  compareAddresses,
  curve,
  HISTORY_RANGES,
  inRanges,
  isIpv6,
  METRICS,
  macsOf,
  normalizeMac,
  SOURCE_KINDS,
  SOURCE_OBJECT_KINDS,
  suggestMatch,
} from "@ratatosk/core";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import {
  clusters,
  devices,
  interfaces,
  metricSettings,
  networks,
  services,
  sourceObjects,
  sources,
  storages,
} from "../db/schema.ts";
import { assertDeviceLinks } from "../devices/input.ts";
import { SourceError } from "../integrations/common.ts";
import { HETZNER_CLOUD_URL } from "../integrations/hetzner/index.ts";
import { changeWorkspace, conflict, notFound, Refusal, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { isUuid } from "../lib/uuid.ts";
import { jsonBody, queryParams } from "../lib/validate.ts";
import { refreshStatuses } from "../monitoring/status.ts";
import type { Tx } from "../workspaces/create.ts";
import { readSource, type SourceConnector } from "./connect.ts";
import { measurements } from "./metrics.ts";
import {
  assignedTo,
  candidatesFor,
  chosenSource,
  isCurrent,
  loadObjects,
  loadSettings,
  type SourceObject,
  thresholdsOf,
} from "./objects.ts";
import { applyPlacement, syncSource } from "./sync.ts";

const address = z
  .string()
  .trim()
  .max(500)
  .transform((value, context) => {
    const url = URL.canParse(value) ? new URL(value) : null;
    if (url && /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search) {
      return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
    }
    context.addIssue({ code: "custom", message: "not an http(s) address" });
    return z.NEVER;
  });

const settings = z.object({
  kind: z.enum(SOURCE_KINDS),
  url: address.optional(),
  username: z.string().trim().max(200).default(""),
  /** Left out when editing: the stored one stays. */
  secret: z.string().max(500).default(""),
  fingerprint: z
    .string()
    .regex(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)
    .nullable()
    .default(null),
});
const named = settings.extend({ name: z.string().trim().min(1).max(100) });

type Input = z.output<typeof settings>;

/** Healthchecks knows its users by the API key alone. */
const hasAddress = (input: Input) =>
  input.kind === "hetzner" || !!(input.url && (input.username || input.kind === "healthchecks"));
const ADDRESS_MISSING = { message: "needs an address and a user", path: ["url"] };
const sourceInput = named.refine(hasAddress, ADDRESS_MISSING);
const testInput = settings
  .extend({ sourceId: z.uuid().optional() })
  .refine(hasAddress, ADDRESS_MISSING);

/** Hetzner is one fixed service: its token is never sent to an address somebody typed in. */
const complete = <T extends Input>(input: T) =>
  input.kind === "hetzner"
    ? { ...input, url: HETZNER_CLOUD_URL, username: "", fingerprint: null }
    : {
        ...input,
        url: input.url as string,
        username: input.kind === "healthchecks" ? "" : input.username,
      };
type Settings = ReturnType<typeof complete<Input>>;

const objectIds = z.array(z.uuid()).min(1).max(2000);

type SourceRow = typeof sources.$inferSelect;

const refused = (message: string) => conflict("source_failed", message);

export function sourceRoutes({
  db,
  now,
  secrets,
  connector,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  now: () => Date;
  secrets: SecretBox;
  connector: SourceConnector;
  mw: ReturnType<typeof authMiddleware>;
}) {
  const sync = (id: string) => syncSource({ db, connector, secrets, now }, id);

  /**
   * The credential to use: the one given, or the stored one, which only ever goes where it went
   * before.
   */
  function secretFor(input: Settings, stored: SourceRow | undefined) {
    if (input.fingerprint && !input.url.startsWith("https:")) {
      throw refused("Only https has a certificate to accept.");
    }
    if (input.kind === "proxmox" && !input.url.startsWith("https:")) {
      throw refused("Proxmox VE is reached over https.");
    }
    if (input.secret) return input.secret;
    const same =
      stored &&
      stored.kind === input.kind &&
      stored.url === input.url &&
      stored.username === input.username &&
      stored.fingerprint === input.fingerprint;
    if (!same) throw refused("Enter the credential again.");
    try {
      return secrets.open(stored.secret);
    } catch {
      throw refused("The stored credential can't be read. Enter it again.");
    }
  }

  /** Nothing is saved that can't be read. */
  async function test(input: Settings, stored?: SourceRow) {
    const secret = secretFor(input, stored);
    try {
      const reading = await readSource(connector, { ...input, secret });
      return { secret, objects: reading.objects.length, warnings: reading.warnings };
    } catch (error) {
      if (error instanceof SourceError) throw refused(error.message);
      throw error;
    }
  }

  const find = async (workspaceId: string, id: string) => {
    const [row] = isUuid(id)
      ? await db
          .select()
          .from(sources)
          .where(and(eq(sources.id, id), eq(sources.workspaceId, workspaceId)))
      : [];
    if (!row) throw notFound("Source");
    return row;
  };

  return new Hono<SessionEnv>()
    .onError(refusals)
    .get("/:workspaceId/sources", requireWorkspaceRole("viewer"), async (c) => {
      const rows = await db
        .select()
        .from(sources)
        .where(eq(sources.workspaceId, c.get("workspace").id))
        .orderBy(asc(sources.name), asc(sources.id));
      return c.json({
        sources: rows.map(({ secret: _, workspaceId: __, ...row }) => row),
      });
    })
    .post(
      "/:workspaceId/sources/certificate",
      requireWorkspaceRole("owner"),
      jsonBody(z.object({ url: address })),
      async (c) => {
        try {
          return c.json(await connector.inspect(c.req.valid("json").url));
        } catch (error) {
          if (error instanceof SourceError) throw refused(error.message);
          throw error;
        }
      },
    )
    .post(
      "/:workspaceId/sources/test",
      requireWorkspaceRole("owner"),
      jsonBody(testInput),
      async (c) => {
        const { sourceId, ...input } = complete(c.req.valid("json"));
        const stored = sourceId ? await find(c.get("workspace").id, sourceId) : undefined;
        const { objects, warnings } = await test(input, stored);
        return c.json({ objects, warnings });
      },
    )
    .post(
      "/:workspaceId/sources",
      requireWorkspaceRole("owner"),
      jsonBody(sourceInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = complete(c.req.valid("json"));
        const { secret } = await test(input);
        const [row] = await db
          .insert(sources)
          .values({ ...input, secret: secrets.seal(secret), workspaceId })
          .returning({ id: sources.id });
        const { id } = row as { id: string };
        await sync(id);
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/sources/:sourceId",
      requireWorkspaceRole("owner"),
      jsonBody(sourceInput),
      async (c) => {
        const stored = await find(c.get("workspace").id, c.req.param("sourceId"));
        const input = complete(c.req.valid("json"));
        if (input.kind !== stored.kind) throw refused("The kind of a source stays.");
        const { secret } = await test(input, stored);
        await db
          .update(sources)
          .set({ ...input, secret: secrets.seal(secret) })
          .where(eq(sources.id, stored.id));
        await sync(stored.id);
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/sources/:sourceId", requireWorkspaceRole("owner"), async (c) => {
      const workspaceId = c.get("workspace").id;
      const { id } = await find(workspaceId, c.req.param("sourceId"));
      await changeWorkspace(db, workspaceId, (tx) => tx.delete(sources).where(eq(sources.id, id)));
      await refreshStatuses(db, workspaceId, now());
      return c.body(null, 204);
    })
    .post("/:workspaceId/sources/:sourceId/sync", requireWorkspaceRole("editor"), async (c) => {
      const { id } = await find(c.get("workspace").id, c.req.param("sourceId"));
      await sync(id);
      return c.body(null, 204);
    })
    .get("/:workspaceId/source-objects", requireWorkspaceRole("viewer"), async (c) => {
      const workspaceId = c.get("workspace").id;
      const at = now();
      const [objects, deviceRows, interfaceRows, clusterRows, storageRows, serviceRows] =
        await Promise.all([
          loadObjects(db as unknown as Tx, workspaceId),
          db.select().from(devices).where(eq(devices.workspaceId, workspaceId)),
          db.select().from(interfaces).where(eq(interfaces.workspaceId, workspaceId)),
          db.select().from(clusters).where(eq(clusters.workspaceId, workspaceId)),
          db.select().from(storages).where(eq(storages.workspaceId, workspaceId)),
          db.select().from(services).where(eq(services.workspaceId, workspaceId)),
        ]);
      const candidates = deviceRows.map((device) => ({
        id: device.id,
        name: device.name,
        macs: interfaceRows.flatMap((e) => (e.deviceId === device.id && e.mac ? e.mac : [])),
      }));
      const byName = ({ id, name }: { id: string; name: string }) => ({ id, name, macs: [] });
      const clusterCandidates = clusterRows.map(byName);
      const storageCandidates = storageRows.map(byName);
      const serviceCandidates = serviceRows.map(byName);
      const listed = [...objects].sort(
        (a, b) =>
          a.source.name.localeCompare(b.source.name) ||
          SOURCE_OBJECT_KINDS.indexOf(a.kind) - SOURCE_OBJECT_KINDS.indexOf(b.kind) ||
          a.name.localeCompare(b.name, "en", { numeric: true }),
      );
      return c.json({
        objects: listed.map((object) => {
          const macs = macsOf(object.data);
          // A lease belongs to whoever has its MAC address.
          const owner =
            object.kind === "lease"
              ? (interfaceRows.find((e) => e.mac && macs.includes(e.mac))?.deviceId ?? null)
              : object.deviceId;
          // Only devices and storages that have no object of this source yet can take one.
          const taken = new Set(
            objects.flatMap((o) =>
              o.sourceId === object.sourceId ? (o.deviceId ?? o.storageId ?? []) : [],
            ),
          );
          const match = { name: object.name, macs };
          const pool = isStorage(object.kind) ? storageCandidates : candidates;
          const suggestion =
            owner || object.clusterId || object.storageId || object.serviceId
              ? null
              : object.kind === "healthcheck"
                ? // A service can have several checks.
                  suggestMatch(match, serviceCandidates)
                : object.kind === "cluster"
                  ? suggestMatch(match, clusterCandidates)
                  : suggestMatch(
                      match,
                      pool.filter((d) => !taken.has(d.id)),
                    );
          return {
            id: object.id,
            sourceId: object.sourceId,
            sourceName: object.source.name,
            kind: object.kind,
            name: object.name,
            state: isCurrent(object, at) ? object.state : object.state && ("unknown" as const),
            node: object.data.node ?? null,
            macs,
            addresses: [
              ...(object.data.nics ?? []).flatMap((nic) => nic.addresses),
              ...(object.data.lease ? [object.data.lease.address] : []),
            ].sort(compareAddresses),
            ignored: object.ignored,
            gone: object.goneAt !== null,
            deviceId: owner,
            clusterId: object.clusterId,
            storageId: object.storageId,
            serviceId: object.serviceId,
            suggestion,
          };
        }),
      });
    })
    .post(
      "/:workspaceId/source-objects/create",
      requireWorkspaceRole("editor"),
      jsonBody(z.object({ ids: objectIds, locationId: z.uuid().nullable().default(null) })),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { ids, locationId } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          await assertDeviceLinks(tx, workspaceId, { locationId, hardwareId: null });
          const all = await loadObjects(tx, workspaceId);
          const wanted = findObjects(all, ids);
          for (const object of wanted) await createFrom(tx, object, all, locationId);
          await applyPlacement(tx, workspaceId);
        });
        await refreshStatuses(db, workspaceId, now());
        return c.body(null, 204);
      },
    )
    .post(
      "/:workspaceId/source-objects/assign",
      requireWorkspaceRole("editor"),
      jsonBody(
        z.object({
          assignments: z
            .array(z.object({ id: z.uuid(), targetId: z.uuid().nullable() }))
            .min(1)
            .max(2000),
        }),
      ),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { assignments } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          for (const { id, targetId } of assignments) {
            const all = await loadObjects(tx, workspaceId);
            const [object] = findObjects(all, [id]);
            await assign(tx, object as SourceObject, all, targetId);
          }
          await applyPlacement(tx, workspaceId);
        });
        await refreshStatuses(db, workspaceId, now());
        return c.body(null, 204);
      },
    )
    .post(
      "/:workspaceId/source-objects/ignore",
      requireWorkspaceRole("editor"),
      jsonBody(z.object({ ids: objectIds, ignored: z.boolean() })),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { ids, ignored } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          findObjects(await loadObjects(tx, workspaceId), ids);
          await tx.update(sourceObjects).set({ ignored }).where(inArray(sourceObjects.id, ids));
        });
        return c.body(null, 204);
      },
    )
    .get(
      "/:workspaceId/devices/:deviceId/metrics",
      requireWorkspaceRole("viewer"),
      queryParams(z.object({ range: z.enum(HISTORY_RANGES).default("day") })),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { range } = c.req.valid("query");
        const at = now();
        const tx = db as unknown as Tx;
        const device = await findInWorkspace(
          tx,
          devices,
          workspaceId,
          c.req.param("deviceId"),
          "Device",
        );
        const own = assignedTo(await loadObjects(tx, workspaceId), device.id);
        const chosen = await loadSettings(tx, workspaceId);
        // Not every source has network metrics: without one, they aren't listed as missing.
        const listed = METRICS.filter(
          (metric) => !metric.startsWith("network") || candidatesFor(own, metric).length > 0,
        );
        const metrics = await Promise.all(
          listed.map(async (metric) => {
            const setting = chosen.find((s) => s.deviceId === device.id && s.metric === metric);
            const object = chosenSource(own, metric, setting, at);
            const current = object && isCurrent(object, at);
            return {
              metric,
              sourceObjectId: object?.id ?? null,
              candidates: candidatesFor(own, metric).map((o) => ({
                id: o.id,
                label: `${o.source.name} · ${o.name}`,
              })),
              value: current ? (object.data.metrics?.[metric] ?? null) : null,
              unavailable: !object
                ? null
                : !current
                  ? `${object.source.name} can't be read.`
                  : (object.data.unavailable?.[metric] ?? null),
              ...thresholdsOf(metric, setting),
              points: curve(await measurements(db, device.id, metric, range, at), range, at),
            };
          }),
        );
        return c.json({ metrics });
      },
    )
    .put(
      "/:workspaceId/devices/:deviceId/metrics/:metric",
      requireWorkspaceRole("editor"),
      jsonBody(
        z.object({
          sourceObjectId: z.uuid().nullable(),
          warnAt: z.number().int().min(1).max(100).nullable(),
          downAt: z.number().int().min(1).max(100).nullable(),
        }),
      ),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const metric = z.enum(METRICS).safeParse(c.req.param("metric"));
        if (!metric.success) throw notFound("Metric");
        const input = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const device = await findInWorkspace(
            tx,
            devices,
            workspaceId,
            c.req.param("deviceId"),
            "Device",
          );
          const own = assignedTo(await loadObjects(tx, workspaceId), device.id);
          const known = candidatesFor(own, metric.data).some((o) => o.id === input.sourceObjectId);
          if (input.sourceObjectId && !known) throw notFound("Source");
          const key = { workspaceId, deviceId: device.id, metric: metric.data };
          await tx
            .insert(metricSettings)
            .values({ ...key, ...input })
            .onConflictDoUpdate({
              target: [metricSettings.deviceId, metricSettings.metric],
              set: input,
            });
        });
        await refreshStatuses(db, workspaceId, now());
        return c.body(null, 204);
      },
    );

  function findObjects(all: readonly SourceObject[], ids: readonly string[]): SourceObject[] {
    // Clusters first, then nodes, then what runs on them.
    const found = all.filter((object) => ids.includes(object.id));
    if (found.length !== new Set(ids).size)
      throw new Refusal(404, "not_found", "Object not found.");
    return found.sort(
      (a, b) => SOURCE_OBJECT_KINDS.indexOf(a.kind) - SOURCE_OBJECT_KINDS.indexOf(b.kind),
    );
  }
}

/** The network for an address, a LAN first; without an address, the only LAN. */
async function networkOf(tx: Tx, workspaceId: string, ip: string | undefined) {
  const all = await tx
    .select()
    .from(networks)
    .where(eq(networks.workspaceId, workspaceId))
    .orderBy(asc(networks.createdAt), asc(networks.id));
  const lans = all.filter((n) => n.kind === "lan");
  if (!ip) return lans.length === 1 ? lans[0] : undefined;
  const covering = [...lans, ...all.filter((n) => n.kind !== "lan" && n.kind !== "internet")].find(
    (n) => inRanges(ip, n.ranges),
  );
  // Few enter the IPv6 range of their LAN, so not being covered says little.
  return covering ?? (isIpv6(ip) && lans.length === 1 ? lans[0] : undefined);
}

const macTaken = async (tx: Tx, workspaceId: string, mac: string) =>
  (
    await tx
      .select({ id: interfaces.id })
      .from(interfaces)
      .where(and(eq(interfaces.workspaceId, workspaceId), eq(interfaces.mac, mac)))
      .limit(1)
  ).length > 0;

/** A lease becomes an interface with its MAC address; the lease itself delivers the address. */
async function addLease(tx: Tx, object: SourceObject, deviceId: string) {
  const { workspaceId } = object;
  const lease = object.data.lease as NonNullable<typeof object.data.lease>;
  if (await macTaken(tx, workspaceId, lease.mac)) {
    throw conflict("already_known", `${object.name} belongs to a device already.`);
  }
  const network = await networkOf(tx, workspaceId, lease.address);
  if (!network) {
    throw conflict("no_network", `No network covers ${lease.address}. Create one first.`);
  }
  const own = await tx.select().from(interfaces).where(eq(interfaces.deviceId, deviceId));
  const same = own.find((e) => e.networkId === network.id && e.mac === null);
  if (same) {
    await tx.update(interfaces).set({ mac: lease.mac }).where(eq(interfaces.id, same.id));
    return;
  }
  await tx.insert(interfaces).values({
    workspaceId,
    deviceId,
    networkId: network.id,
    mac: normalizeMac(lease.mac),
    hostname: lease.hostname,
    addresses: [],
  });
}

async function createFrom(
  tx: Tx,
  object: SourceObject,
  all: readonly SourceObject[],
  locationId: string | null,
) {
  const { workspaceId, kind } = object;
  if (kind === "healthcheck") {
    throw conflict("not_creatable", "A check is assigned to a service that exists.");
  }
  if (object.deviceId || object.clusterId || object.storageId) {
    throw conflict("already_known", `${object.name} is assigned already.`);
  }
  if (object.goneAt) throw conflict("gone", `${object.name} is gone.`);
  const name = (kind === "lease" ? object.name.split(".")[0] : object.name)?.slice(0, 100) ?? "";
  if (kind === "cluster") {
    const [row] = await tx
      .insert(clusters)
      .values({ workspaceId, name })
      .returning({ id: clusters.id });
    await tx
      .update(sourceObjects)
      .set({ clusterId: (row as { id: string }).id, ignored: false })
      .where(eq(sourceObjects.id, object.id));
    return;
  }
  if (kind === "volume" || kind === "storage_box") {
    const [row] = await tx
      .insert(storages)
      .values({ workspaceId, name, kind })
      .returning({ id: storages.id });
    await tx
      .update(sourceObjects)
      .set({ storageId: (row as { id: string }).id, ignored: false })
      .where(eq(sourceObjects.id, object.id));
    return;
  }
  const [row] = await tx
    .insert(devices)
    .values({
      workspaceId,
      name,
      // What is rented isn't where the things at home are.
      locationId: kind === "server" ? null : locationId,
      form: kind === "server" ? "hosted" : isGuest(kind) ? "virtual" : "physical",
      roles: kind === "lease" ? [] : ["server"],
    })
    .returning({ id: devices.id });
  const deviceId = (row as { id: string }).id;
  if (kind === "lease") {
    await addLease(tx, object, deviceId);
    return;
  }
  if (kind === "server") await addServerInterfaces(tx, object, deviceId);
  for (const nic of kind === "server" ? [] : (object.data.nics ?? [])) {
    if (nic.mac && (await macTaken(tx, workspaceId, nic.mac))) continue;
    const network = await networkOf(tx, workspaceId, [...nic.addresses].sort(compareAddresses)[0]);
    if (!network) continue;
    await tx.insert(interfaces).values({
      workspaceId,
      deviceId,
      networkId: network.id,
      name: nic.name.slice(0, 64),
      mac: nic.mac,
      addresses: nic.addresses
        // The IPv6 addresses of a known card are delivered on every read (`shownAddresses`).
        .filter((ip) => inRanges(ip, network.ranges) && !(nic.mac && isIpv6(ip)))
        .map((ip) => ({
          address: ip,
          method: all.some((o) => o.data.lease?.address === ip && !o.data.lease.static)
            ? ("dhcp" as const)
            : ("static" as const),
        })),
    });
  }
  await tx
    .update(sourceObjects)
    .set({ deviceId, ignored: false })
    .where(eq(sourceObjects.id, object.id));
}

const isStorage = (kind: SourceObject["kind"]) => kind === "volume" || kind === "storage_box";
const isGuest = (kind: SourceObject["kind"]) => kind === "vm" || kind === "container";

/** A device or storage takes one object of each source. */
function assertFree(
  object: SourceObject,
  all: readonly SourceObject[],
  target: { name: string },
  isOnTarget: (other: SourceObject) => boolean,
) {
  const other = all.some(
    (o) => o.id !== object.id && o.sourceId === object.sourceId && isOnTarget(o),
  );
  if (other) {
    throw conflict(
      "already_assigned",
      `${target.name} has an object of ${object.source.name} already.`,
    );
  }
}

/**
 * The interfaces of a rented server, as far as the device has none in that network yet: its public
 * address in "Internet", and its private networks, which are created if nothing covers them.
 */
async function addServerInterfaces(tx: Tx, object: SourceObject, deviceId: string) {
  const { workspaceId } = object;
  for (const nic of object.data.nics ?? []) {
    if (nic.mac && (await macTaken(tx, workspaceId, nic.mac))) continue;
    const [ip] = nic.addresses;
    let network = nic.internet
      ? (
          await tx
            .select()
            .from(networks)
            .where(and(eq(networks.workspaceId, workspaceId), eq(networks.kind, "internet")))
        )[0]
      : await networkOf(tx, workspaceId, ip);
    if (!network && nic.network) {
      [network] = await tx
        .insert(networks)
        .values({
          workspaceId,
          name: nic.network.name.slice(0, 100),
          kind: "provider",
          ranges: [nic.network.range],
        })
        .returning();
    }
    if (!network) continue;
    const networkId = network.id;
    const own = await tx.select().from(interfaces).where(eq(interfaces.deviceId, deviceId));
    const same = own.find((e) => e.networkId === networkId);
    if (same) {
      if (nic.mac && !same.mac) {
        await tx.update(interfaces).set({ mac: nic.mac }).where(eq(interfaces.id, same.id));
      }
      continue;
    }
    await tx.insert(interfaces).values({
      workspaceId,
      deviceId,
      networkId,
      name: nic.name.slice(0, 64),
      mac: nic.mac,
      addresses: nic.addresses
        .filter((address) => !isIpv6(address))
        .map((address) => ({ address, method: "static" as const })),
    });
  }
}

async function assign(
  tx: Tx,
  object: SourceObject,
  all: readonly SourceObject[],
  targetId: string | null,
) {
  const { workspaceId, kind } = object;
  const set = (values: {
    deviceId?: string | null;
    clusterId?: string | null;
    storageId?: string | null;
    serviceId?: string | null;
  }) => tx.update(sourceObjects).set(values).where(eq(sourceObjects.id, object.id));
  if (kind === "cluster") {
    if (targetId) await findInWorkspace(tx, clusters, workspaceId, targetId, "Cluster");
    await set({ clusterId: targetId });
    return;
  }
  if (kind === "healthcheck") {
    if (targetId) await findInWorkspace(tx, services, workspaceId, targetId, "Service");
    await set({ serviceId: targetId });
    await tx.update(sourceObjects).set({ ignored: false }).where(eq(sourceObjects.id, object.id));
    return;
  }
  if (isStorage(kind)) {
    if (targetId) {
      const storage = await findInWorkspace(tx, storages, workspaceId, targetId, "Storage");
      assertFree(object, all, storage, (o) => o.storageId === storage.id);
    }
    await set({ storageId: targetId });
    await tx.update(sourceObjects).set({ ignored: false }).where(eq(sourceObjects.id, object.id));
    return;
  }
  if (!targetId) {
    if (kind === "lease") throw conflict("by_mac", "A lease belongs to whoever has its MAC.");
    await set({ deviceId: null });
    return;
  }
  const device = await findInWorkspace(tx, devices, workspaceId, targetId, "Device");
  if (kind === "lease") {
    await addLease(tx, object, device.id);
    return;
  }
  assertFree(object, all, device, (o) => o.deviceId === device.id);
  // What the object is says something about the device it is.
  if (kind === "node" && !device.roles.includes("server")) {
    await tx
      .update(devices)
      .set({ roles: ["server", ...device.roles] })
      .where(eq(devices.id, device.id));
  }
  if (isGuest(kind) && device.form !== "virtual") {
    await tx.update(devices).set({ form: "virtual" }).where(eq(devices.id, device.id));
  }
  if (kind === "server") {
    await tx.update(devices).set({ form: "hosted" }).where(eq(devices.id, device.id));
    await addServerInterfaces(tx, object, device.id);
  }
  await set({ deviceId: device.id });
  await tx.update(sourceObjects).set({ ignored: false }).where(eq(sourceObjects.id, object.id));
}
