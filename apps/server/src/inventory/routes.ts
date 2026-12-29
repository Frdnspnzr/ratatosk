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
import { locationRoutes } from "../locations/routes.ts";
import { monitoringRoutes } from "../monitoring/routes.ts";
import { networkRoutes } from "../networks/routes.ts";
import { serviceRoutes } from "../services/routes.ts";

export function inventoryRoutes({
  db,
  now,
  mw,
}: {
  db: Database;
  now: () => Date;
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
      ]);
      return c.json({
        locations: locationRows,
        networks: networkRows,
        devices: deviceRows.map((device) => ({
          ...device,
          interfaces: interfaceRows.filter((entry) => entry.deviceId === device.id),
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
    .route("/", monitoringRoutes({ db, now, mw }));
}
