/** Status and pausing (RAT-13): `/api/workspaces/:workspaceId/status` and `…/pause`. */
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { clusters, devices, domains, services, statusEvents, storages } from "../db/schema.ts";
import { changeWorkspace, notFound, refusals } from "../lib/domain.ts";
import { jsonBody } from "../lib/validate.ts";
import { refreshStatuses } from "./status.ts";

const RECENT_EVENTS = 30;
const pausable = {
  device: devices,
  cluster: clusters,
  service: services,
  storage: storages,
  domain: domains,
} as const;

export function monitoringRoutes({
  db,
  now,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  now: () => Date;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .get("/:workspaceId/status", requireWorkspaceRole("viewer"), async (c) => {
      const workspaceId = c.get("workspace").id;
      const computed = await refreshStatuses(db, workspaceId, now());
      const events = await db
        .select({
          id: statusEvents.id,
          thingId: statusEvents.thingId,
          thingName: statusEvents.thingName,
          from: statusEvents.from,
          to: statusEvents.to,
          at: statusEvents.at,
        })
        .from(statusEvents)
        .where(eq(statusEvents.workspaceId, workspaceId))
        .orderBy(desc(statusEvents.at), desc(statusEvents.id))
        .limit(RECENT_EVENTS);
      return c.json({ things: Object.fromEntries(computed), events });
    })
    .post(
      "/:workspaceId/pause",
      requireWorkspaceRole("editor"),
      jsonBody(
        z.object({
          kind: z.enum(["device", "cluster", "service", "storage", "domain"]),
          id: z.uuid(),
          paused: z.boolean(),
        }),
      ),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { kind, id, paused } = c.req.valid("json");
        const table = pausable[kind] as typeof devices;
        await changeWorkspace(db, workspaceId, async (tx) => {
          const changed = await tx
            .update(table)
            .set({ paused })
            .where(and(eq(table.id, id), eq(table.workspaceId, workspaceId)))
            .returning({ id: table.id });
          if (changed.length === 0) throw notFound("Thing");
        });
        await refreshStatuses(db, workspaceId, now());
        return c.body(null, 204);
      },
    );
}
