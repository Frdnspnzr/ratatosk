/** What depends on what in a workspace, to refuse cycles. */
import { reachable } from "@ratatosk/core";
import { eq } from "drizzle-orm";
import { devices, services } from "../db/schema.ts";
import type { Tx } from "../workspaces/create.ts";
import { conflict } from "./domain.ts";

/** Ids of devices, clusters and services → what they can't work without (a cluster: its nodes). */
export async function dependencyGraph(tx: Tx, workspaceId: string) {
  const deviceRows = await tx.select().from(devices).where(eq(devices.workspaceId, workspaceId));
  const serviceRows = await tx.select().from(services).where(eq(services.workspaceId, workspaceId));
  const graph = new Map<string, string[]>();
  const add = (from: string, to: string | null) => {
    if (to) graph.set(from, [...(graph.get(from) ?? []), to]);
  };
  for (const device of deviceRows) {
    add(device.id, device.runsOnDeviceId);
    add(device.id, device.runsOnClusterId);
    if (device.nodeOfId) add(device.nodeOfId, device.id);
  }
  for (const service of serviceRows) {
    add(service.id, service.hostId);
    add(service.id, service.parentId);
  }
  return graph;
}

/** Call after the change, inside its transaction: nothing may depend on itself. */
export async function assertNoCycle(tx: Tx, workspaceId: string, ids: readonly string[]) {
  const graph = await dependencyGraph(tx, workspaceId);
  const next = (id: string) => graph.get(id) ?? [];
  for (const id of ids) {
    const onward = next(id);
    if (onward.includes(id) || onward.some((other) => reachable(other, next).has(id))) {
      throw conflict("cycle", "That would make it depend on itself.");
    }
  }
}
