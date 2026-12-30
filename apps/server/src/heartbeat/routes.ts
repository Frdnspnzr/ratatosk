/** The workspace's heartbeat: `/api/workspaces/:workspaceId/heartbeat`, for owners. */
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import { heartbeats } from "../db/schema.ts";
import { jsonBody } from "../lib/validate.ts";
import { type PingDeps, ping } from "./ping.ts";

const url = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), "not a web address");

export function heartbeatRoutes({
  mw: { requireWorkspaceRole },
  ...deps
}: PingDeps & { mw: ReturnType<typeof authMiddleware> }) {
  const { db } = deps;
  const read = async (workspaceId: string) => {
    const [row] = await db.select().from(heartbeats).where(eq(heartbeats.workspaceId, workspaceId));
    return {
      url: row?.url ?? null,
      lastPingAt: row?.lastPingAt ?? null,
      error: row?.error ?? "",
    };
  };
  return new Hono<SessionEnv>()
    .get("/:workspaceId/heartbeat", requireWorkspaceRole("owner"), async (c) =>
      c.json(await read(c.get("workspace").id)),
    )
    .put(
      "/:workspaceId/heartbeat",
      requireWorkspaceRole("owner"),
      jsonBody(z.object({ url: url.nullable() })),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const value = c.req.valid("json").url;
        if (value === null) {
          await db.delete(heartbeats).where(eq(heartbeats.workspaceId, workspaceId));
        } else {
          await db
            .insert(heartbeats)
            .values({ workspaceId, url: value })
            .onConflictDoUpdate({
              target: heartbeats.workspaceId,
              set: { url: value, lastPingAt: null, error: "" },
            });
          // Right away, so a typo shows.
          await ping(deps, workspaceId, value);
        }
        return c.json(await read(workspaceId));
      },
    );
}
