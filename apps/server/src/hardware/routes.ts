/** Hardware inventory (RTK-7): `/api/workspaces/:workspaceId/hardware`. */
import { count, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { devices, hardware, locations } from "../db/schema.ts";
import { changeWorkspace, conflict, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";
import { hardwareInput, insertHardware } from "./input.ts";

export function hardwareRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/hardware",
      requireWorkspaceRole("editor"),
      jsonBody(hardwareInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const id = await changeWorkspace(db, workspaceId, (tx) =>
          insertHardware(tx, workspaceId, c.req.valid("json")),
        );
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/hardware/:hardwareId",
      requireWorkspaceRole("editor"),
      jsonBody(hardwareInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            hardware,
            workspaceId,
            c.req.param("hardwareId"),
            "Hardware",
          );
          if (input.locationId) {
            await findInWorkspace(tx, locations, workspaceId, input.locationId, "Location");
          }
          const [linked] = await tx
            .select({ n: count() })
            .from(devices)
            .where(eq(devices.hardwareId, id));
          if ((linked?.n ?? 0) > input.quantity) {
            throw conflict(
              "units_in_use",
              `${linked?.n} devices are linked to it, so the quantity can't be ${input.quantity}.`,
            );
          }
          await tx.update(hardware).set(input).where(eq(hardware.id, id));
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/hardware/:hardwareId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          hardware,
          workspaceId,
          c.req.param("hardwareId"),
          "Hardware",
        );
        // Linked devices stay; they just aren't linked any more.
        await tx.delete(hardware).where(eq(hardware.id, id));
      });
      return c.body(null, 204);
    });
}
