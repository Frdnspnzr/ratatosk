/**
 * The inventory of a workspace: one read with everything (a home's infrastructure is small, and
 * pages, filters, warnings and the search work from it) and the changes of each area.
 */
import { type CheckState, currentState, judgeDomain } from "@ratatosk/core";
import { asc, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import { checkRoutes } from "../checks/routes.ts";
import { clusterRoutes } from "../clusters/routes.ts";
import { connectionRoutes } from "../connections/routes.ts";
import type { Database } from "../db/client.ts";
import {
  checks,
  clusters,
  connectionPoints,
  connections,
  devices,
  discoveredHosts,
  domains,
  hardware,
  interfaces,
  locations,
  networks,
  serviceStorages,
  services,
  sources,
  storages,
  wifiAccessPoints,
  wifis,
} from "../db/schema.ts";
import { deviceRoutes } from "../devices/routes.ts";
import { discoveryRoutes } from "../discovery/routes.ts";
import { expectedTarget } from "../domains/expect.ts";
import type { DnsLookup } from "../domains/resolve.ts";
import { domainRoutes } from "../domains/routes.ts";
import { hardwareRoutes } from "../hardware/routes.ts";
import { heartbeatRoutes } from "../heartbeat/routes.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { locationRoutes } from "../locations/routes.ts";
import { monitoringRoutes } from "../monitoring/routes.ts";
import { dhcpOf, seenAddresses } from "../networks/addresses.ts";
import { networkRoutes } from "../networks/routes.ts";
import { notificationRoutes } from "../notifications/routes.ts";
import { serviceRoutes } from "../services/routes.ts";
import type { SourceConnector } from "../sources/connect.ts";
import { deliveredInterface, shownAddresses } from "../sources/interfaces.ts";
import {
  assignedTo,
  deliveredAttachment,
  deliveredNodeOf,
  deliveredPlacement,
  deliveredStorage,
  findings,
  isCurrent,
  loadObjects,
  loadSettings,
  serviceFindings,
  storageFindings,
} from "../sources/objects.ts";
import { sourceRoutes } from "../sources/routes.ts";
import { storageRoutes } from "../storages/routes.ts";
import { wifiRoutes } from "../wifi/routes.ts";
import type { Tx } from "../workspaces/create.ts";

export function inventoryRoutes({
  db,
  now,
  mw,
  secrets,
  connector,
  dns,
  fetch: outgoing,
}: {
  db: Database;
  now: () => Date;
  secrets: SecretBox;
  connector: SourceConnector;
  dns: DnsLookup;
  fetch: typeof fetch;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .use("*", mw.requireSession)
    .get("/:workspaceId/inventory", mw.requireWorkspaceRole("viewer"), async (c) => {
      const id = c.get("workspace").id;
      const at = now();
      const [
        locationRows,
        networkRows,
        deviceRows,
        interfaceRows,
        hardwareRows,
        clusterRows,
        serviceRows,
        checkRows,
        objects,
        metricRows,
        pointRows,
        connectionRows,
        wifiRows,
        accessPointRows,
        storageRows,
        useRows,
        domainRows,
        hostRows,
        sourceRows,
      ] = await Promise.all([
        db
          .select({ id: locations.id, name: locations.name })
          .from(locations)
          .where(eq(locations.workspaceId, id))
          .orderBy(asc(locations.name)),
        db
          .select({
            id: networks.id,
            name: networks.name,
            kind: networks.kind,
            ranges: networks.ranges,
            dhcpRanges: networks.dhcpRanges,
            vlanId: networks.vlanId,
          })
          .from(networks)
          .where(eq(networks.workspaceId, id))
          .orderBy(asc(networks.name)),
        db
          .select({
            id: devices.id,
            name: devices.name,
            form: devices.form,
            roles: devices.roles,
            locationId: devices.locationId,
            hardwareId: devices.hardwareId,
            notes: devices.notes,
            nodeOfId: devices.nodeOfId,
            runsOnDeviceId: devices.runsOnDeviceId,
            runsOnClusterId: devices.runsOnClusterId,
            currentNodeId: devices.currentNodeId,
            paused: devices.paused,
          })
          .from(devices)
          .where(eq(devices.workspaceId, id))
          .orderBy(asc(devices.name)),
        db
          .select({
            id: interfaces.id,
            deviceId: interfaces.deviceId,
            networkId: interfaces.networkId,
            wifiId: interfaces.wifiId,
            name: interfaces.name,
            mac: interfaces.mac,
            hostname: interfaces.hostname,
            gateway: interfaces.gateway,
            addresses: interfaces.addresses,
          })
          .from(interfaces)
          .where(eq(interfaces.workspaceId, id))
          .orderBy(asc(interfaces.createdAt), asc(interfaces.id)),
        db
          .select({
            id: hardware.id,
            category: hardware.category,
            manufacturer: hardware.manufacturer,
            model: hardware.model,
            serialNumber: hardware.serialNumber,
            purchaseDate: hardware.purchaseDate,
            priceMinor: hardware.priceMinor,
            currency: hardware.currency,
            seller: hardware.seller,
            warrantyEnd: hardware.warrantyEnd,
            locationId: hardware.locationId,
            condition: hardware.condition,
            quantity: hardware.quantity,
            notes: hardware.notes,
          })
          .from(hardware)
          .where(eq(hardware.workspaceId, id))
          .orderBy(asc(hardware.category), asc(hardware.manufacturer), asc(hardware.model)),
        db
          .select({
            id: clusters.id,
            name: clusters.name,
            notes: clusters.notes,
            paused: clusters.paused,
          })
          .from(clusters)
          .where(eq(clusters.workspaceId, id))
          .orderBy(asc(clusters.name)),
        db
          .select({
            id: services.id,
            name: services.name,
            hostId: services.hostId,
            parentId: services.parentId,
            managedById: services.managedById,
            urls: services.urls,
            notes: services.notes,
            paused: services.paused,
          })
          .from(services)
          .where(eq(services.workspaceId, id))
          .orderBy(asc(services.name)),
        db
          .select()
          .from(checks)
          .where(eq(checks.workspaceId, id))
          .orderBy(asc(checks.createdAt), asc(checks.id)),
        loadObjects(db as unknown as Tx, id),
        loadSettings(db as unknown as Tx, id),
        db
          .select({
            id: connectionPoints.id,
            name: connectionPoints.name,
            kind: connectionPoints.kind,
            locationId: connectionPoints.locationId,
            notes: connectionPoints.notes,
          })
          .from(connectionPoints)
          .where(eq(connectionPoints.workspaceId, id))
          .orderBy(asc(connectionPoints.name)),
        db
          .select()
          .from(connections)
          .where(eq(connections.workspaceId, id))
          .orderBy(asc(connections.createdAt), asc(connections.id)),
        db
          .select({
            id: wifis.id,
            ssid: wifis.ssid,
            networkId: wifis.networkId,
            notes: wifis.notes,
          })
          .from(wifis)
          .where(eq(wifis.workspaceId, id))
          .orderBy(asc(wifis.ssid), asc(wifis.createdAt)),
        db.select().from(wifiAccessPoints).where(eq(wifiAccessPoints.workspaceId, id)),
        db
          .select()
          .from(storages)
          .where(eq(storages.workspaceId, id))
          .orderBy(asc(storages.name), asc(storages.id)),
        db.select().from(serviceStorages).where(eq(serviceStorages.workspaceId, id)),
        db
          .select()
          .from(domains)
          .where(eq(domains.workspaceId, id))
          .orderBy(asc(domains.name), asc(domains.id)),
        db
          .select()
          .from(discoveredHosts)
          .where(eq(discoveredHosts.workspaceId, id))
          .orderBy(desc(discoveredHosts.lastSeenAt), asc(discoveredHosts.id)),
        db
          .select({ name: sources.name, dhcpRanges: sources.dhcpRanges })
          .from(sources)
          .where(eq(sources.workspaceId, id))
          .orderBy(asc(sources.createdAt), asc(sources.id)),
      ]);
      const documented = {
        devices: deviceRows,
        services: serviceRows,
        interfaces: interfaceRows,
        networks: networkRows,
        objects,
      };
      const seen = seenAddresses(documented, hostRows);
      const sourcesOf = (thingId: string) =>
        assignedTo(objects, thingId).map((object) => ({
          objectId: object.id,
          sourceName: object.source.name,
          kind: object.kind,
          name: object.name,
          state: isCurrent(object, at) ? object.state : object.state && ("unknown" as const),
          gone: object.goneAt !== null,
        }));
      const end = (deviceId: string | null, pointId: string | null) =>
        deviceId
          ? { type: "device" as const, id: deviceId }
          : { type: "point" as const, id: pointId as string };
      return c.json({
        locations: locationRows,
        networks: networkRows.map((network) => ({
          ...network,
          /** What its DHCP server hands out, and the source that says so, if one does. */
          dhcp: dhcpOf(network, networkRows, sourceRows),
          /** Addresses sources and scans know, documented or not. */
          seen: seen.get(network.id) ?? [],
        })),
        devices: deviceRows.map((device) => ({
          ...device,
          interfaces: interfaceRows
            .filter((entry) => entry.deviceId === device.id)
            .map((entry) => ({
              ...entry,
              /** The source that has this interface, and what it knows it by. */
              delivered: deliveredInterface(entry, documented),
              addresses: shownAddresses(entry, documented),
            })),
          sources: sourcesOf(device.id),
          /** What sources find wrong with it. */
          problems: findings(device.id, objects, metricRows, at)
            .filter((finding) => finding.state !== "ok")
            .map((finding) => finding.message),
          /** The source that says where it runs, or which cluster it is a node of. */
          placementFrom:
            device.form === "virtual"
              ? (deliveredPlacement(device.id, objects)?.source ?? null)
              : null,
          nodeFrom: deliveredNodeOf(device.id, objects)?.source ?? null,
        })),
        hardware: hardwareRows,
        storages: storageRows.map(
          ({ workspaceId: _, createdAt: __, updatedAt: ___, ...storage }) => ({
            ...storage,
            serviceIds: useRows.filter((u) => u.storageId === storage.id).map((u) => u.serviceId),
            sources: sourcesOf(storage.id),
            /** Size and usage as a source says them; they go before what was entered. */
            delivered: deliveredStorage(storage.id, objects, at),
            attachmentFrom: deliveredAttachment(storage.id, objects)?.source ?? null,
            problems: storageFindings(storage, objects, at)
              .filter((finding) => finding.state !== "ok")
              .map((finding) => finding.message),
          }),
        ),
        connectionPoints: pointRows,
        connections: connectionRows.map((row) => ({
          id: row.id,
          kind: row.kind,
          a: end(row.aDeviceId, row.aPointId),
          b: end(row.bDeviceId, row.bPointId),
          label: row.label,
          cableType: row.cableType,
          lengthCm: row.lengthCm,
          color: row.color,
          hardwareId: row.hardwareId,
        })),
        wifis: wifiRows.map((wifi) => ({
          ...wifi,
          accessPointIds: accessPointRows
            .filter((entry) => entry.wifiId === wifi.id)
            .map((entry) => entry.deviceId),
        })),
        clusters: clusterRows,
        services: serviceRows.map((service) => ({
          ...service,
          sources: sourcesOf(service.id),
          problems: serviceFindings(service.id, objects, at)
            .filter((finding) => finding.state !== "ok")
            .map((finding) => finding.message),
        })),
        domains: domainRows.map(({ workspaceId: _, createdAt: __, updatedAt: ___, ...domain }) => {
          const expected = expectedTarget(domain, documented);
          return { ...domain, expected, ...judgeDomain(expected, domain, at) };
        }),
        checks: checkRows.map((check) => ({
          id: check.id,
          deviceId: check.deviceId,
          serviceId: check.serviceId,
          storageId: check.storageId,
          probeId: check.probeId,
          config: check.config,
          intervalSeconds: check.intervalSeconds,
          state: currentState({ ...check, state: check.state as CheckState | null }, at),
          message: check.message,
          lastCheckedAt: check.lastCheckedAt,
        })),
      });
    })
    .route("/", locationRoutes({ db, mw }))
    .route("/", networkRoutes({ db, mw }))
    .route("/", deviceRoutes({ db, mw }))
    .route("/", hardwareRoutes({ db, mw }))
    .route("/", discoveryRoutes({ db, now, mw }))
    .route("/", clusterRoutes({ db, mw }))
    .route("/", serviceRoutes({ db, mw }))
    .route("/", storageRoutes({ db, mw }))
    .route("/", checkRoutes({ db, mw }))
    .route("/", monitoringRoutes({ db, now, mw }))
    .route("/", connectionRoutes({ db, mw }))
    .route("/", wifiRoutes({ db, mw }))
    .route("/", sourceRoutes({ db, now, mw, secrets, connector }))
    .route("/", domainRoutes({ db, now, mw, dns }))
    .route("/", heartbeatRoutes({ db, now, mw, fetch: outgoing }))
    .route("/", notificationRoutes({ db, now, mw, secrets, fetch: outgoing }));
}
