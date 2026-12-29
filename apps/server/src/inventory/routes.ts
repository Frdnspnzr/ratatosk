/**
 * The inventory of a workspace: one read with everything (a home's infrastructure is small, and
 * pages, filters, warnings and the search work from it) and the changes of each area.
 */
import { type CheckState, currentState } from "@ratatosk/core";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import { checkRoutes } from "../checks/routes.ts";
import { clusterRoutes } from "../clusters/routes.ts";
import type { Database } from "../db/client.ts";
import {
  checks,
  clusters,
  devices,
  hardware,
  interfaces,
  locations,
  networks,
  services,
} from "../db/schema.ts";
import { deviceRoutes } from "../devices/routes.ts";
import { discoveryRoutes } from "../discovery/routes.ts";
import { hardwareRoutes } from "../hardware/routes.ts";
import type { SecretBox } from "../lib/secret-box.ts";
import { locationRoutes } from "../locations/routes.ts";
import { monitoringRoutes } from "../monitoring/routes.ts";
import { networkRoutes } from "../networks/routes.ts";
import { serviceRoutes } from "../services/routes.ts";
import type { SourceConnector } from "../sources/connect.ts";
import {
  assignedTo,
  deliveredNodeOf,
  deliveredPlacement,
  findings,
  isCurrent,
  loadObjects,
  loadSettings,
  shownAddresses,
} from "../sources/objects.ts";
import { sourceRoutes } from "../sources/routes.ts";
import type { Tx } from "../workspaces/create.ts";

export function inventoryRoutes({
  db,
  now,
  mw,
  secrets,
  connector,
}: {
  db: Database;
  now: () => Date;
  secrets: SecretBox;
  connector: SourceConnector;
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
      ]);
      return c.json({
        locations: locationRows,
        networks: networkRows,
        devices: deviceRows.map((device) => ({
          ...device,
          interfaces: interfaceRows
            .filter((entry) => entry.deviceId === device.id)
            .map((entry) => ({
              ...entry,
              addresses: shownAddresses(
                entry,
                networkRows.find((n) => n.id === entry.networkId)?.ranges ?? [],
                objects,
              ),
            })),
          sources: assignedTo(objects, device.id).map((object) => ({
            objectId: object.id,
            sourceName: object.source.name,
            kind: object.kind,
            name: object.name,
            state: isCurrent(object, at) ? object.state : ("unknown" as const),
            gone: object.goneAt !== null,
          })),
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
        clusters: clusterRows,
        services: serviceRows,
        checks: checkRows.map((check) => ({
          id: check.id,
          deviceId: check.deviceId,
          serviceId: check.serviceId,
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
    .route("/", checkRoutes({ db, mw }))
    .route("/", monitoringRoutes({ db, now, mw }))
    .route("/", sourceRoutes({ db, now, mw, secrets, connector }));
}
