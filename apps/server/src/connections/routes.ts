/** Connections and connection points (RTK-19): `…/connections`, `…/connection-points`. */
import { CONNECTION_KINDS, CONNECTION_POINT_KINDS } from "@ratatosk/core";
import { eq, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { connectionPoints, connections, devices, hardware, locations } from "../db/schema.ts";
import { linkedUnits } from "../hardware/input.ts";
import { changeWorkspace, conflict, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";
import type { Tx } from "../workspaces/create.ts";

const pointInput = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(CONNECTION_POINT_KINDS),
  locationId: z.uuid().nullable().default(null),
  notes: z.string().trim().max(5000).default(""),
});

const end = z.object({ type: z.enum(["device", "point"]), id: z.uuid() });
const shortText = z.string().trim().max(100).default("");

const connectionInput = z.object({
  kind: z.enum(CONNECTION_KINDS),
  a: end,
  b: end,
  label: shortText,
  cableType: shortText,
  lengthCm: z.number().int().min(1).max(10_000_000).nullable().default(null),
  color: shortText,
  hardwareId: z.uuid().nullable().default(null),
});
type ConnectionInput = z.output<typeof connectionInput>;

/** The row to store: both ends exist here, and only a cable has a cable's properties. */
async function connectionRow(
  tx: Tx,
  workspaceId: string,
  input: ConnectionInput,
  connectionId?: string,
) {
  const { a, b, kind } = input;
  if (a.type === b.type && a.id === b.id) {
    throw conflict("same_end", "A connection needs two different ends.");
  }
  for (const side of [a, b]) {
    if (side.type === "device") {
      await findInWorkspace(tx, devices, workspaceId, side.id, "Device");
      continue;
    }
    const point = await findInWorkspace(
      tx,
      connectionPoints,
      workspaceId,
      side.id,
      "Connection point",
    );
    if (kind === "wireless" && point.kind !== "provider_line") {
      throw conflict("passive_end", `${point.name} is passive, so only a cable can end there.`);
    }
  }
  const cable = kind === "cable";
  const hardwareId = cable ? input.hardwareId : null;
  if (hardwareId) {
    const item = await findInWorkspace(tx, hardware, workspaceId, hardwareId, "Hardware");
    if ((await linkedUnits(tx, item.id, { connectionId })) >= item.quantity) {
      throw conflict("units_in_use", `All ${item.quantity} of this hardware are linked already.`);
    }
  }
  const column = (side: ConnectionInput["a"], type: "device" | "point") =>
    side.type === type ? side.id : null;
  return {
    kind,
    aDeviceId: column(a, "device"),
    aPointId: column(a, "point"),
    bDeviceId: column(b, "device"),
    bPointId: column(b, "point"),
    label: input.label,
    cableType: cable ? input.cableType : "",
    lengthCm: cable ? input.lengthCm : null,
    color: cable ? input.color : "",
    hardwareId,
  };
}

export function connectionRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/connections",
      requireWorkspaceRole("editor"),
      jsonBody(connectionInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          const values = await connectionRow(tx, workspaceId, c.req.valid("json"));
          const [row] = await tx
            .insert(connections)
            .values({ ...values, workspaceId })
            .returning({ id: connections.id });
          return (row as { id: string }).id;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/connections/:connectionId",
      requireWorkspaceRole("editor"),
      jsonBody(connectionInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            connections,
            workspaceId,
            c.req.param("connectionId"),
            "Connection",
          );
          const values = await connectionRow(tx, workspaceId, c.req.valid("json"), id);
          await tx.update(connections).set(values).where(eq(connections.id, id));
        });
        return c.body(null, 204);
      },
    )
    .delete(
      "/:workspaceId/connections/:connectionId",
      requireWorkspaceRole("editor"),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            connections,
            workspaceId,
            c.req.param("connectionId"),
            "Connection",
          );
          await tx.delete(connections).where(eq(connections.id, id));
        });
        return c.body(null, 204);
      },
    )
    .post(
      "/:workspaceId/connection-points",
      requireWorkspaceRole("editor"),
      jsonBody(pointInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          if (input.locationId) {
            await findInWorkspace(tx, locations, workspaceId, input.locationId, "Location");
          }
          const [row] = await tx
            .insert(connectionPoints)
            .values({ ...input, workspaceId })
            .returning({ id: connectionPoints.id });
          return (row as { id: string }).id;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/connection-points/:pointId",
      requireWorkspaceRole("editor"),
      jsonBody(pointInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            connectionPoints,
            workspaceId,
            c.req.param("pointId"),
            "Connection point",
          );
          if (input.locationId) {
            await findInWorkspace(tx, locations, workspaceId, input.locationId, "Location");
          }
          if (input.kind !== "provider_line") {
            const [wireless] = (
              await tx
                .select({ kind: connections.kind })
                .from(connections)
                .where(or(eq(connections.aPointId, id), eq(connections.bPointId, id)))
            ).filter((row) => row.kind === "wireless");
            if (wireless) {
              throw conflict(
                "passive_end",
                "A wireless link ends here, so it stays a provider line.",
              );
            }
          }
          await tx.update(connectionPoints).set(input).where(eq(connectionPoints.id, id));
        });
        return c.body(null, 204);
      },
    )
    .delete(
      "/:workspaceId/connection-points/:pointId",
      requireWorkspaceRole("editor"),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            connectionPoints,
            workspaceId,
            c.req.param("pointId"),
            "Connection point",
          );
          const used = await tx
            .select({ id: connections.id })
            .from(connections)
            .where(or(eq(connections.aPointId, id), eq(connections.bPointId, id)));
          if (used.length > 0) {
            throw conflict(
              "in_use",
              used.length === 1
                ? "A connection ends here. Delete it first."
                : `${used.length} connections end here. Delete them first.`,
            );
          }
          await tx.delete(connectionPoints).where(eq(connectionPoints.id, id));
        });
        return c.body(null, 204);
      },
    );
}
