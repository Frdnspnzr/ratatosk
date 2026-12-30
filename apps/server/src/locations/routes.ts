/** Locations (RTK-4): `/api/workspaces/:workspaceId/locations`. */
import { and, eq, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { connectionPoints, devices, hardware, locations, storages } from "../db/schema.ts";
import { changeWorkspace, conflict, listNames, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";
import type { Tx } from "../workspaces/create.ts";

const locationInput = z.object({ name: z.string().trim().min(1).max(100) });

async function assertNameFree(tx: Tx, workspaceId: string, name: string, except?: string) {
  const [taken] = await tx
    .select({ id: locations.id })
    .from(locations)
    .where(
      and(
        eq(locations.workspaceId, workspaceId),
        sql`lower(${locations.name}) = lower(${name})`,
        except ? ne(locations.id, except) : undefined,
      ),
    );
  if (taken) throw conflict("name_taken", `There is already a location called ${name}.`);
}

export function locationRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/locations",
      requireWorkspaceRole("editor"),
      jsonBody(locationInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { name } = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          await assertNameFree(tx, workspaceId, name);
          const [row] = await tx
            .insert(locations)
            .values({ workspaceId, name })
            .returning({ id: locations.id });
          return (row as { id: string }).id;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/locations/:locationId",
      requireWorkspaceRole("editor"),
      jsonBody(locationInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { name } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            locations,
            workspaceId,
            c.req.param("locationId"),
            "Location",
          );
          await assertNameFree(tx, workspaceId, name, id);
          await tx.update(locations).set({ name }).where(eq(locations.id, id));
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/locations/:locationId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          locations,
          workspaceId,
          c.req.param("locationId"),
          "Location",
        );
        const used = await tx
          .select({ name: devices.name })
          .from(devices)
          .where(eq(devices.locationId, id))
          .orderBy(devices.name);
        const bought = await tx
          .select({ category: hardware.category, model: hardware.model })
          .from(hardware)
          .where(eq(hardware.locationId, id));
        const points = await tx
          .select({ name: connectionPoints.name })
          .from(connectionPoints)
          .where(eq(connectionPoints.locationId, id));
        const stored = await tx
          .select({ name: storages.name })
          .from(storages)
          .where(eq(storages.locationId, id));
        const names = [
          ...used.map((d) => d.name),
          ...bought.map((h) => h.model || h.category),
          ...points.map((p) => p.name),
          ...stored.map((s) => s.name),
        ];
        if (names.length > 0) {
          throw conflict("in_use", `Still in use by ${listNames(names)}.`);
        }
        await tx.delete(locations).where(eq(locations.id, id));
      });
      return c.body(null, 204);
    });
}
