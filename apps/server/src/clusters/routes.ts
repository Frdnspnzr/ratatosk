/** Clusters (RTK-10): `/api/workspaces/:workspaceId/clusters`. */
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { clusters, devices, storages } from "../db/schema.ts";
import { changeWorkspace, conflict, listNames, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { assertNoCycle } from "../lib/graph.ts";
import { jsonBody } from "../lib/validate.ts";
import { deliveredNodeOf, loadObjects } from "../sources/objects.ts";
import type { Tx } from "../workspaces/create.ts";

const clusterInput = z.object({
  name: z.string().trim().min(1).max(100),
  notes: z.string().trim().max(5000).default(""),
  nodeIds: z.array(z.uuid()).max(100).default([]),
});

async function setNodes(tx: Tx, workspaceId: string, clusterId: string, nodeIds: string[]) {
  for (const nodeId of nodeIds) {
    const node = await findInWorkspace(tx, devices, workspaceId, nodeId, "Device");
    if (!node.roles.includes("server")) {
      throw conflict("role_missing", `${node.name} needs the role server to be a node.`);
    }
    if (node.nodeOfId && node.nodeOfId !== clusterId) {
      throw conflict("node_taken", `${node.name} is a node of another cluster already.`);
    }
  }
  const objects = await loadObjects(tx, workspaceId);
  const members = await tx.select().from(devices).where(eq(devices.nodeOfId, clusterId));
  for (const member of members) {
    const delivered = deliveredNodeOf(member.id, objects);
    if (delivered?.clusterId === clusterId && !nodeIds.includes(member.id)) {
      throw conflict("from_source", `${member.name} is a node according to ${delivered.source}.`);
    }
  }
  const stays = nodeIds.length > 0 ? notInArray(devices.id, nodeIds) : undefined;
  const leaving = await tx
    .update(devices)
    .set({ nodeOfId: null })
    .where(and(eq(devices.nodeOfId, clusterId), stays))
    .returning({ id: devices.id });
  if (leaving.length > 0) {
    await tx
      .update(devices)
      .set({ currentNodeId: null })
      .where(
        inArray(
          devices.currentNodeId,
          leaving.map((node) => node.id),
        ),
      );
  }
  if (nodeIds.length > 0) {
    await tx.update(devices).set({ nodeOfId: clusterId }).where(inArray(devices.id, nodeIds));
    await assertNoCycle(tx, workspaceId, [clusterId]);
  }
}

export function clusterRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/clusters",
      requireWorkspaceRole("editor"),
      jsonBody(clusterInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { nodeIds, ...input } = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          const [row] = await tx
            .insert(clusters)
            .values({ ...input, workspaceId })
            .returning({ id: clusters.id });
          const clusterId = (row as { id: string }).id;
          await setNodes(tx, workspaceId, clusterId, nodeIds);
          return clusterId;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/clusters/:clusterId",
      requireWorkspaceRole("editor"),
      jsonBody(clusterInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { nodeIds, ...input } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            clusters,
            workspaceId,
            c.req.param("clusterId"),
            "Cluster",
          );
          await tx.update(clusters).set(input).where(eq(clusters.id, id));
          await setNodes(tx, workspaceId, id, nodeIds);
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/clusters/:clusterId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          clusters,
          workspaceId,
          c.req.param("clusterId"),
          "Cluster",
        );
        const guests = await tx
          .select({ name: devices.name })
          .from(devices)
          .where(eq(devices.runsOnClusterId, id))
          .orderBy(devices.name);
        if (guests.length > 0) {
          throw conflict("in_use", `${listNames(guests.map((g) => g.name))} run on it.`);
        }
        const attached = await tx
          .select({ name: storages.name })
          .from(storages)
          .where(eq(storages.clusterId, id))
          .orderBy(storages.name);
        if (attached.length > 0) {
          throw conflict(
            "in_use",
            `${listNames(attached.map((s) => s.name))} attached to it. Delete or move that first.`,
          );
        }
        await tx.update(devices).set({ currentNodeId: null }).where(eq(devices.nodeOfId, id));
        await tx.delete(clusters).where(eq(clusters.id, id));
      });
      return c.body(null, 204);
    });
}
