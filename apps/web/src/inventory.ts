/** The workspace's inventory: one query with everything, and the way to change it. */
import {
  addressWarnings,
  compareAddresses,
  type DeviceForm,
  type DeviceRole,
  inRanges,
} from "@ratatosk/core";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import type { InferResponseType } from "hono/client";
import { api } from "./api.ts";
import { meQuery } from "./session.ts";

const inventoryEndpoint = api.workspaces[":workspaceId"].inventory.$get;
export type Inventory = InferResponseType<typeof inventoryEndpoint, 200>;
export type Device = Inventory["devices"][number];
export type Interface = Device["interfaces"][number];
export type Network = Inventory["networks"][number];
export type Hardware = Inventory["hardware"][number];
export type Location = Inventory["locations"][number];
export type Cluster = Inventory["clusters"][number];
export type Service = Inventory["services"][number];
export type Check = Inventory["checks"][number];
export type Connection = Inventory["connections"][number];
export type ConnectionPoint = Inventory["connectionPoints"][number];
export type Wifi = Inventory["wifis"][number];
export type Storage = Inventory["storages"][number];
export type Domain = Inventory["domains"][number];
export type { DeviceForm, DeviceRole };

export const inventoryQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: ["workspace", workspaceId, "inventory"],
    queryFn: async () => {
      const res = await inventoryEndpoint({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    // Check results arrive on their own.
    refetchInterval: 15_000,
  });

export function useWorkspaceId(): string {
  return (useParams({ strict: false }) as { workspaceId: string }).workspaceId;
}

/** Only owners set up checks. */
export function useIsOwner(): boolean {
  const workspaceId = useWorkspaceId();
  const me = useQuery(meQuery);
  return me.data?.workspaces.find((w) => w.id === workspaceId)?.role === "owner";
}

const statusEndpoint = api.workspaces[":workspaceId"].status.$get;
export type StatusReport = InferResponseType<typeof statusEndpoint, 200>;

export function useStatus() {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: ["workspace", workspaceId, "status"],
    queryFn: async () => {
      const res = await statusEndpoint({ param: { workspaceId } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 10_000,
  });
}

/** What runs inside: services by host or by the service they run in. */
export const servicesIn = (inventory: Inventory, id: string) =>
  inventory.services.filter((s) => s.hostId === id || s.parentId === id);

/**
 * A service together with the server it runs on, however deeply nested: the same software often runs
 * on several servers, so its name alone doesn't say which one is meant.
 */
export function serviceLabel(inventory: Inventory, service: Service): string {
  let root: Service | undefined = service;
  while (root?.parentId) {
    const { parentId }: Service = root;
    root = inventory.services.find((s) => s.id === parentId);
  }
  const host = inventory.devices.find((d) => d.id === root?.hostId);
  return host ? `${service.name} (${host.name})` : service.name;
}

/** Whether the signed-in user may change things here (the API enforces it as well). */
export function useCanEdit(): boolean {
  const workspaceId = useWorkspaceId();
  const me = useQuery(meQuery);
  const role = me.data?.workspaces.find((w) => w.id === workspaceId)?.role;
  return role !== undefined && role !== "viewer";
}

interface Answer {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/** Sends a change; throws what the server says is wrong with it. */
export async function send<T = unknown>(request: Promise<Answer>): Promise<T> {
  const res = await request;
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  throw new Error(
    body.message ??
      (res.status === 400
        ? "Please check what you entered."
        : "That didn't work. Please try again."),
  );
}

/** A change to the workspace: afterwards everything shown is loaded again. */
export function useChange<TInput, TResult = unknown>(
  change: (input: TInput) => Promise<TResult>,
  onDone?: (result: TResult) => void,
) {
  const queryClient = useQueryClient();
  const workspaceId = useWorkspaceId();
  return useMutation({
    mutationFn: change,
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["workspace", workspaceId] });
      onDone?.(result);
    },
  });
}

/** What a piece of hardware is called. */
export const hardwareName = (item: Hardware) =>
  [item.manufacturer, item.model].filter(Boolean).join(" ") || item.category;

/** How many devices, cables and storages are linked to it. */
export const unitsInUse = (inventory: Inventory, hardwareId: string) =>
  inventory.devices.filter((device) => device.hardwareId === hardwareId).length +
  inventory.connections.filter((connection) => connection.hardwareId === hardwareId).length +
  inventory.storages.filter((storage) => storage.hardwareId === hardwareId).length;

export const deviceAddresses = (device: Device) =>
  device.interfaces
    .flatMap((entry) => entry.addresses.map((a) => a.address))
    .sort(compareAddresses);

export const warningsOf = (inventory: Inventory, network: Network) =>
  addressWarnings({
    ranges: network.ranges,
    addresses: inventory.devices.flatMap((device) =>
      device.interfaces
        .filter((entry) => entry.networkId === network.id)
        .flatMap((entry) =>
          entry.addresses.filter((a) => !a.gone).map((a) => ({ ...a, deviceId: device.id })),
        ),
    ),
  });

/** Where new things most likely are: the location with the most devices. */
export function mainLocationId({ locations, devices }: Inventory): string | null {
  const count = (id: string) => devices.filter((device) => device.locationId === id).length;
  return [...locations].sort((a, b) => count(b.id) - count(a.id))[0]?.id ?? null;
}

/** The network an address belongs to, by its range; a LAN wins. */
export const networkFor = (networks: readonly Network[], address: string) =>
  [...networks]
    .sort((a, b) => Number(a.kind !== "lan") - Number(b.kind !== "lan"))
    .find((network) => network.kind !== "internet" && inRanges(address, network.ranges));
