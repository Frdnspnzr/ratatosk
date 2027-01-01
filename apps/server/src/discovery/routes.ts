/** Discovery (RAT-8): `/api/workspaces/:workspaceId/discovery`. */
import {
  ADDRESS_METHODS,
  type AddressMethod,
  compareAddresses,
  DEVICE_FORMS,
  inRanges,
  isPrivateMac,
  isProbeConnected,
} from "@ratatosk/core";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { devices, discoveredHosts, interfaces, networks, probes, scans } from "../db/schema.ts";
import { assertDeviceLinks, deviceName, deviceRoles } from "../devices/input.ts";
import { changeWorkspace, conflict, notFound, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";
import { loadInterfaces } from "../sources/interfaces.ts";
import { leaseHostnames, loadObjects } from "../sources/objects.ts";
import type { Tx } from "../workspaces/create.ts";
import { expireScans, requestScans } from "./scans.ts";
import { macVendor } from "./vendor.ts";

type HostRow = typeof discoveredHosts.$inferSelect;
type InterfaceRow = Awaited<ReturnType<typeof loadInterfaces>>[number];

/**
 * The device a found host already is: the one it was made into or assigned to, or one with its
 * MAC address. An address alone only counts where MAC addresses can't tell.
 */
export function knownDevice(
  host: HostRow,
  all: readonly Pick<InterfaceRow, "deviceId" | "mac" | "addresses">[],
): string | null {
  if (host.deviceId) return host.deviceId;
  const byMac = all.find((entry) => entry.mac === host.mac);
  if (byMac) return byMac.deviceId;
  const byAddress = all.find(
    (entry) =>
      (entry.mac === null || isPrivateMac(host.mac)) &&
      entry.addresses.some((a) => host.addresses.includes(a.address)),
  );
  return byAddress?.deviceId ?? null;
}

/** A scan that found no name takes the one a lease knows. */
const named = (host: HostRow, names: ReadonlyMap<string, string>): HostRow => ({
  ...host,
  hostname: host.hostname || (names.get(host.mac) ?? ""),
});

async function findHosts(tx: Tx, workspaceId: string, ids: readonly string[]): Promise<HostRow[]> {
  const found = await tx
    .select()
    .from(discoveredHosts)
    .where(
      and(eq(discoveredHosts.workspaceId, workspaceId), inArray(discoveredHosts.id, [...ids])),
    );
  if (found.length !== new Set(ids).size) throw notFound("Found host");
  const names = leaseHostnames(await loadObjects(tx, workspaceId));
  return found.map((host) => named(host, names));
}

/** The interface a found host gets in each network that covers one of its addresses. */
async function interfacesFor(tx: Tx, workspaceId: string, host: HostRow, method: AddressMethod) {
  const all = await tx
    .select()
    .from(networks)
    .where(eq(networks.workspaceId, workspaceId))
    .orderBy(asc(networks.createdAt), asc(networks.id));
  // A LAN wins where several networks use the same range.
  const ordered = [...all].sort((a, b) => Number(a.kind !== "lan") - Number(b.kind !== "lan"));
  const byNetwork = new Map<string, string[]>();
  for (const address of [...host.addresses].sort(compareAddresses)) {
    const network = ordered.find((n) => n.kind !== "internet" && inRanges(address, n.ranges));
    if (!network) {
      throw conflict(
        "no_network",
        `No network covers ${address}. Create one with its range first.`,
      );
    }
    byNetwork.set(network.id, [...(byNetwork.get(network.id) ?? []), address]);
  }
  return [...byNetwork].map(([networkId, addresses]) => ({
    networkId,
    workspaceId,
    mac: host.mac,
    hostname: host.hostname,
    addresses: addresses.map((address) => ({ address, method })),
  }));
}

const assertUnknown = (host: HostRow, all: readonly InterfaceRow[]) => {
  if (knownDevice(host, all)) {
    throw conflict("already_known", `${host.addresses[0]} belongs to a device already.`);
  }
};

const method = z.enum(ADDRESS_METHODS).default("dhcp");
const newDevices = z.object({
  locationId: z.uuid().nullable().default(null),
  method,
  hosts: z
    .array(
      z.object({
        hostId: z.uuid(),
        name: deviceName,
        form: z.enum(DEVICE_FORMS).default("physical"),
        roles: deviceRoles,
      }),
    )
    .min(1)
    .max(500),
});

export function discoveryRoutes({
  db,
  now,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  now: () => Date;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .get("/:workspaceId/discovery", requireWorkspaceRole("viewer"), async (c) => {
      const workspaceId = c.get("workspace").id;
      const at = now();
      await expireScans(db as unknown as Tx, workspaceId, at);
      const probeRows = await db
        .select()
        .from(probes)
        .where(eq(probes.workspaceId, workspaceId))
        .orderBy(asc(probes.name));
      const scanRows = await db
        .select()
        .from(scans)
        .where(eq(scans.workspaceId, workspaceId))
        .orderBy(desc(scans.createdAt), desc(scans.id));
      // The newest scan per probe says what is going on; the newest finished one, what is there.
      const newest = probeRows.flatMap((p) => scanRows.find((s) => s.probeId === p.id) ?? []);
      const finished = new Set(
        probeRows.flatMap(
          (p) => scanRows.find((s) => s.probeId === p.id && s.status === "done")?.id ?? [],
        ),
      );
      const hostRows = await db
        .select()
        .from(discoveredHosts)
        .where(eq(discoveredHosts.workspaceId, workspaceId));
      const all = await loadInterfaces(db as unknown as Tx, workspaceId);
      const names = leaseHostnames(await loadObjects(db as unknown as Tx, workspaceId));
      return c.json({
        probes: probeRows.map((probe) => ({
          id: probe.id,
          name: probe.name,
          canScan: probe.canScan,
          connected: isProbeConnected(probe.lastSeenAt, at),
        })),
        scans: newest.map(({ id, probeId, status, ranges, error, createdAt, finishedAt }) => ({
          id,
          probeId,
          status,
          ranges,
          error,
          createdAt,
          finishedAt,
        })),
        scanned: finished.size > 0,
        hosts: hostRows
          .filter((host) => host.scanId && finished.has(host.scanId))
          .map((found) => named(found, names))
          .map((host) => ({
            id: host.id,
            mac: host.mac,
            addresses: [...host.addresses].sort(compareAddresses),
            hostname: host.hostname,
            vendor: macVendor(host.mac),
            privateMac: isPrivateMac(host.mac),
            ignored: host.ignored,
            deviceId: knownDevice(host, all),
            firstSeenAt: host.firstSeenAt,
          }))
          .sort((a, b) => compareAddresses(a.addresses[0] ?? "", b.addresses[0] ?? "")),
      });
    })
    .post("/:workspaceId/discovery/scans", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, (tx) => requestScans(tx, workspaceId, now()));
      return c.body(null, 204);
    })
    .post(
      "/:workspaceId/discovery/devices",
      requireWorkspaceRole("editor"),
      jsonBody(newDevices),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        const ids = await changeWorkspace(db, workspaceId, async (tx) => {
          await assertDeviceLinks(tx, workspaceId, {
            locationId: input.locationId,
            hardwareId: null,
          });
          const rows = await findHosts(
            tx,
            workspaceId,
            input.hosts.map((h) => h.hostId),
          );
          const created: string[] = [];
          for (const { hostId, name, form, roles } of input.hosts) {
            const host = rows.find((row) => row.id === hostId) as HostRow;
            const all = await tx
              .select()
              .from(interfaces)
              .where(eq(interfaces.workspaceId, workspaceId));
            assertUnknown(host, all);
            const wanted = await interfacesFor(tx, workspaceId, host, input.method);
            const [device] = await tx
              .insert(devices)
              .values({ workspaceId, name, form, roles, locationId: input.locationId })
              .returning({ id: devices.id });
            const deviceId = (device as { id: string }).id;
            await tx.insert(interfaces).values(wanted.map((entry) => ({ ...entry, deviceId })));
            await tx
              .update(discoveredHosts)
              .set({ deviceId, ignored: false })
              .where(eq(discoveredHosts.id, host.id));
            created.push(deviceId);
          }
          return created;
        });
        return c.json({ deviceIds: ids }, 201);
      },
    )
    .post(
      "/:workspaceId/discovery/hosts/:hostId/assign",
      requireWorkspaceRole("editor"),
      jsonBody(z.object({ deviceId: z.uuid(), method })),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        const hostId = z.uuid().safeParse(c.req.param("hostId"));
        if (!hostId.success) return c.json({ error: "not_found" as const }, 404);
        await changeWorkspace(db, workspaceId, async (tx) => {
          const [host] = await findHosts(tx, workspaceId, [hostId.data]);
          if (!host) throw notFound("Found host");
          const device = await findInWorkspace(tx, devices, workspaceId, input.deviceId, "Device");
          const own = await tx.select().from(interfaces).where(eq(interfaces.deviceId, device.id));
          for (const wanted of await interfacesFor(tx, workspaceId, host, input.method)) {
            // An interface in that network without a MAC address, or with this one, is the same.
            const same = own.find(
              (e) => e.networkId === wanted.networkId && (e.mac === null || e.mac === host.mac),
            );
            if (same) {
              const have = new Set(same.addresses.map((a) => a.address));
              await tx
                .update(interfaces)
                .set({
                  mac: host.mac,
                  hostname: same.hostname || wanted.hostname,
                  addresses: [
                    ...same.addresses,
                    ...wanted.addresses.filter((a) => !have.has(a.address)),
                  ],
                })
                .where(eq(interfaces.id, same.id));
            } else {
              await tx.insert(interfaces).values({ ...wanted, deviceId: device.id });
            }
          }
          await tx
            .update(discoveredHosts)
            .set({ deviceId: device.id, ignored: false })
            .where(eq(discoveredHosts.id, host.id));
        });
        return c.body(null, 204);
      },
    )
    .post(
      "/:workspaceId/discovery/ignore",
      requireWorkspaceRole("editor"),
      jsonBody(z.object({ hostIds: z.array(z.uuid()).min(1).max(1100), ignored: z.boolean() })),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { hostIds, ignored } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          await findHosts(tx, workspaceId, hostIds);
          await tx
            .update(discoveredHosts)
            .set({ ignored })
            .where(inArray(discoveredHosts.id, hostIds));
        });
        return c.body(null, 204);
      },
    );
}
