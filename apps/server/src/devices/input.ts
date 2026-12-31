import {
  ADDRESS_METHODS,
  canBeGateway,
  DEVICE_FORMS,
  DEVICE_ROLES,
  normalizeInterfaceAddress,
  normalizeMac,
} from "@ratatosk/core";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import {
  checks,
  clusters,
  devices,
  hardware,
  interfaces,
  locations,
  networks,
  services,
  wifiAccessPoints,
  wifis,
} from "../db/schema.ts";
import { linkedUnits } from "../hardware/input.ts";
import { conflict, listNames } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import type { Tx } from "../workspaces/create.ts";

export const deviceName = z.string().trim().min(1).max(100);
export const deviceRoles = z
  .array(z.enum(DEVICE_ROLES))
  .transform((roles) => DEVICE_ROLES.filter((role) => roles.includes(role)));

export const deviceInput = z.object({
  name: deviceName,
  form: z.enum(DEVICE_FORMS),
  roles: deviceRoles,
  locationId: z.uuid().nullable().default(null),
  hardwareId: z.uuid().nullable().default(null),
  notes: z.string().trim().max(5000).default(""),
  runsOnDeviceId: z.uuid().nullable().default(null),
  runsOnClusterId: z.uuid().nullable().default(null),
  currentNodeId: z.uuid().nullable().default(null),
});

type Placement = Pick<
  z.output<typeof deviceInput>,
  "form" | "runsOnDeviceId" | "runsOnClusterId" | "currentNodeId"
>;

/** Where a virtual device runs; anything else runs on nothing. */
export async function placementOf(
  tx: Tx,
  workspaceId: string,
  input: Placement,
): Promise<Omit<Placement, "form">> {
  if (input.form !== "virtual") {
    return { runsOnDeviceId: null, runsOnClusterId: null, currentNodeId: null };
  }
  const { runsOnDeviceId, runsOnClusterId } = input;
  if (runsOnDeviceId && runsOnClusterId) {
    throw conflict("two_places", "It runs on a server or on a cluster, not both.");
  }
  if (runsOnDeviceId) {
    const host = await findInWorkspace(tx, devices, workspaceId, runsOnDeviceId, "Device");
    if (!host.roles.includes("server")) {
      throw conflict("role_missing", `${host.name} needs the role server to run devices.`);
    }
  }
  if (runsOnClusterId) {
    await findInWorkspace(tx, clusters, workspaceId, runsOnClusterId, "Cluster");
  }
  let currentNodeId = runsOnClusterId ? input.currentNodeId : null;
  if (currentNodeId) {
    const node = await findInWorkspace(tx, devices, workspaceId, currentNodeId, "Device");
    if (node.nodeOfId !== runsOnClusterId) currentNodeId = null;
  }
  return { runsOnDeviceId, runsOnClusterId, currentNodeId };
}

/** A role stays while something needs it. */
export async function assertRolesFree(
  tx: Tx,
  device: typeof devices.$inferSelect,
  roles: readonly string[],
) {
  const refuse = (why: string) => conflict("role_in_use", why);
  if (!roles.includes("server")) {
    if (device.nodeOfId) throw refuse("It is a cluster node, so it stays a server.");
    const guests = await tx
      .select({ name: devices.name })
      .from(devices)
      .where(eq(devices.runsOnDeviceId, device.id));
    const hosted = await tx
      .select({ name: services.name })
      .from(services)
      .where(eq(services.hostId, device.id));
    const used = [...guests, ...hosted].map((row) => row.name);
    if (used.length > 0) throw refuse(`${listNames(used)} run on it, so it stays a server.`);
  }
  if (!roles.includes("access_point")) {
    const broadcast = await tx
      .select({ name: wifis.ssid })
      .from(wifiAccessPoints)
      .innerJoin(wifis, eq(wifis.id, wifiAccessPoints.wifiId))
      .where(eq(wifiAccessPoints.deviceId, device.id));
    if (broadcast.length > 0) {
      throw refuse(
        `It broadcasts ${listNames(broadcast.map((w) => w.name))}, so it stays an access point.`,
      );
    }
  }
  if (roles.length === 1 && roles[0] === "client") {
    const [check] = await tx
      .select({ id: checks.id })
      .from(checks)
      .where(eq(checks.deviceId, device.id))
      .limit(1);
    if (check) throw refuse("It has checks, and a device that is only a client is not monitored.");
  }
}

const ipAddress = z.string().transform((value, context) => {
  const ip = normalizeInterfaceAddress(value);
  if (ip) return ip;
  context.addIssue({ code: "custom", message: "not an IP address or IPv6 range" });
  return z.NEVER;
});

const macAddress = z.string().transform((value, context) => {
  const mac = normalizeMac(value);
  if (mac) return mac;
  context.addIssue({ code: "custom", message: "not a MAC address" });
  return z.NEVER;
});

export const interfaceInput = z.object({
  networkId: z.uuid(),
  wifiId: z.uuid().nullable().default(null),
  name: z.string().trim().max(64).default(""),
  mac: macAddress.nullable().default(null),
  hostname: z.string().trim().max(253).default(""),
  gateway: z.boolean().default(false),
  addresses: z
    .array(z.object({ address: ipAddress, method: z.enum(ADDRESS_METHODS) }))
    .max(64)
    .default([]),
});

/** The links of a device exist in this workspace, and the hardware has a unit left. */
export async function assertDeviceLinks(
  tx: Tx,
  workspaceId: string,
  input: { locationId: string | null; hardwareId: string | null },
  deviceId?: string,
) {
  if (input.locationId) {
    await findInWorkspace(tx, locations, workspaceId, input.locationId, "Location");
  }
  if (!input.hardwareId) return;
  const item = await findInWorkspace(tx, hardware, workspaceId, input.hardwareId, "Hardware");
  if ((await linkedUnits(tx, item.id, { deviceId })) >= item.quantity) {
    throw conflict("units_in_use", `All ${item.quantity} of this hardware are linked already.`);
  }
}

/** The network exists here, and the device may be its gateway if it says so. */
export async function assertInterface(
  tx: Tx,
  workspaceId: string,
  device: typeof devices.$inferSelect,
  input: z.output<typeof interfaceInput>,
  interfaceId?: string,
) {
  const network = await findInWorkspace(tx, networks, workspaceId, input.networkId, "Network");
  if (input.wifiId) {
    const wifi = await findInWorkspace(tx, wifis, workspaceId, input.wifiId, "Wi-Fi");
    if (wifi.networkId !== network.id) {
      throw conflict("wifi_network", `${wifi.ssid} is not a Wi-Fi of ${network.name}.`);
    }
  }
  if (!input.gateway) return;
  if (network.kind === "internet") {
    throw conflict("no_gateway", "The internet has no gateway.");
  }
  if (!canBeGateway(device.roles)) {
    throw conflict(
      "role_missing",
      "Only a router or an internet gateway can be the gateway of a network.",
    );
  }
  const [other] = await tx
    .select({ name: devices.name })
    .from(interfaces)
    .innerJoin(devices, eq(devices.id, interfaces.deviceId))
    .where(
      and(
        eq(interfaces.networkId, network.id),
        eq(interfaces.gateway, true),
        interfaceId ? ne(interfaces.id, interfaceId) : undefined,
      ),
    );
  if (other) {
    throw conflict("gateway_taken", `${other.name} is already the gateway of ${network.name}.`);
  }
}
