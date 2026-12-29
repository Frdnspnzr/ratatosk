/**
 * Probes (ADR 0105): `/api/probe/report`, where a probe reports with the installation's
 * `PROBE_TOKEN`, and `/api/workspaces/:workspaceId/probes`, where people see them.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import {
  isProbeConnected,
  MAX_CHECKS,
  MAX_SCAN_HOSTS,
  PROBE_REPORT_SECONDS,
  PROBE_TIMEOUT_SECONDS,
} from "@ratatosk/core";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import { checksFor, recordResults } from "../checks/probe.ts";
import type { Database } from "../db/client.ts";
import { probes, users, workspaceMembers } from "../db/schema.ts";
import { expireScans, recordScan, takeScanJob } from "../discovery/scans.ts";
import { changeWorkspace, refusals } from "../lib/domain.ts";
import { isUuid } from "../lib/uuid.ts";
import { jsonBody } from "../lib/validate.ts";
import { refreshStatuses } from "../monitoring/status.ts";
import { ensureOwnWorkspace } from "../workspaces/create.ts";

/** More are refused: whoever has the token must not be able to fill the database. */
export const MAX_PROBES = 20;

const probeReport = z.object({
  name: z.string().trim().min(1).max(100),
  version: z.string().min(1).max(100),
  interfaces: z
    .array(
      z.object({
        name: z.string().min(1).max(64),
        mac: z
          .string()
          .regex(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/)
          .nullable(),
        addresses: z.array(z.union([z.cidrv4(), z.cidrv6()])).max(32),
      }),
    )
    .max(64),
  canScan: z.boolean().default(false),
  canCheck: z.boolean().default(false),
});

const checkResults = z.object({
  results: z
    .array(
      z.object({
        id: z.uuid(),
        outcome: z.enum(["ok", "warning", "failed", "unknown"]),
        message: z.string().max(500),
      }),
    )
    .max(MAX_CHECKS),
});

const scanResult = z.object({
  name: z.string().trim().min(1).max(100),
  hosts: z
    .array(
      z.object({
        ip: z.ipv4(),
        mac: z.string().max(17),
        hostname: z.string().max(253).nullable(),
      }),
    )
    .max(MAX_SCAN_HOSTS),
  error: z.string().max(500).optional(),
});

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Where probes report. Without a configured token there is nothing here. */
export function probeReportRoutes({
  db,
  token,
  singlePerson,
  now,
}: {
  db: Database;
  token: string | undefined;
  singlePerson: boolean;
  now: () => Date;
}) {
  const expected = token && sha256(`Bearer ${token}`);
  const requireToken: MiddlewareHandler = async (c, next) => {
    if (!expected) return c.json({ error: "not_found" as const }, 404);
    const given = sha256(c.req.header("authorization") ?? "");
    if (!timingSafeEqual(given, expected)) return c.json({ error: "unauthorized" as const }, 401);
    await next();
  };
  return new Hono()
    .onError(refusals)
    .post("/report", requireToken, jsonBody(probeReport), async (c) => {
      const workspaceId = await installationWorkspace(db, singlePerson);
      if (!workspaceId) return c.json({ error: "not_set_up" as const }, 503);
      const { name, version, interfaces, canScan, canCheck } = c.req.valid("json");
      const stored = await changeWorkspace(db, workspaceId, async (tx) => {
        const [others] = await tx
          .select({ n: count() })
          .from(probes)
          .where(and(eq(probes.workspaceId, workspaceId), sql`${probes.name} <> ${name}`));
        if ((others?.n ?? 0) >= MAX_PROBES) return false;
        const seen = now();
        const connectedAfter = new Date(seen.getTime() - PROBE_TIMEOUT_SECONDS * 1000);
        const [probe] = await tx
          .insert(probes)
          .values({
            workspaceId,
            name,
            version,
            interfaces,
            canScan,
            canCheck,
            connectedSince: seen,
            lastSeenAt: seen,
          })
          .onConflictDoUpdate({
            target: [probes.workspaceId, probes.name],
            set: {
              version,
              interfaces,
              canScan,
              canCheck,
              lastSeenAt: seen,
              connectedSince: sql`case when ${probes.lastSeenAt} < ${connectedAfter.toISOString()}::timestamptz
                then ${seen.toISOString()}::timestamptz else ${probes.connectedSince} end`,
            },
          })
          .returning({ id: probes.id });
        await expireScans(tx, workspaceId, seen);
        return {
          scan: canScan && probe ? await takeScanJob(tx, probe.id) : undefined,
          checks: canCheck && probe ? await checksFor(tx, workspaceId, probe.id, seen) : undefined,
        };
      });
      if (!stored) return c.json({ error: "too_many_probes" as const }, 409);
      return c.json({
        nextReportSeconds: PROBE_REPORT_SECONDS,
        ...(stored.scan && { scan: stored.scan }),
        ...(stored.checks && { checks: stored.checks }),
      });
    })
    .post("/results", requireToken, jsonBody(checkResults), async (c) => {
      const workspaceId = await installationWorkspace(db, singlePerson);
      if (!workspaceId) return c.json({ error: "not_set_up" as const }, 503);
      const { results } = c.req.valid("json");
      const at = now();
      await changeWorkspace(db, workspaceId, (tx) => recordResults(tx, workspaceId, results, at));
      await refreshStatuses(db, workspaceId, at);
      return c.body(null, 204);
    })
    .post("/scans/:scanId", requireToken, jsonBody(scanResult), async (c) => {
      const workspaceId = await installationWorkspace(db, singlePerson);
      const scanId = c.req.param("scanId");
      if (!workspaceId || !isUuid(scanId)) return c.json({ error: "not_found" as const }, 404);
      const { name, hosts, error } = c.req.valid("json");
      await changeWorkspace(db, workspaceId, (tx) =>
        recordScan(tx, { workspaceId, scanId, probeName: name, hosts, error, now: now() }),
      );
      return c.body(null, 204);
    });
}

/**
 * The workspace that probes with the installation's token belong to: the instance owner's first.
 * Null while the installation has no owner. Several tenants would need a token per workspace.
 */
async function installationWorkspace(
  db: Database,
  singlePerson: boolean,
): Promise<string | undefined> {
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.instanceRole, "owner"));
  if (!owner) return undefined;
  if (singlePerson) await ensureOwnWorkspace(db, owner.id);
  const [membership] = await db
    .select({ id: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.userId, owner.id), eq(workspaceMembers.role, "owner")))
    .orderBy(asc(workspaceMembers.createdAt), asc(workspaceMembers.workspaceId))
    .limit(1);
  return membership?.id;
}

export function probeRoutes({
  db,
  configured,
  version,
  now,
  mw: { requireSession, requireWorkspaceRole },
}: {
  db: Database;
  /** Whether this installation has a `PROBE_TOKEN`. */
  configured: boolean;
  /** The app's version, to tell when a probe runs another one. */
  version: string;
  now: () => Date;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .use("*", requireSession)
    .get("/:workspaceId/probes", requireWorkspaceRole("viewer"), async (c) => {
      const rows = await db
        .select()
        .from(probes)
        .where(eq(probes.workspaceId, c.get("workspace").id))
        .orderBy(asc(probes.name));
      const at = now();
      return c.json({
        configured,
        probes: rows.map((probe) => ({
          id: probe.id,
          name: probe.name,
          version: probe.version,
          sameVersion: probe.version === version,
          interfaces: probe.interfaces,
          connected: isProbeConnected(probe.lastSeenAt, at),
          connectedSince: probe.connectedSince,
          lastSeenAt: probe.lastSeenAt,
        })),
      });
    })
    .delete("/:workspaceId/probes/:probeId", requireWorkspaceRole("editor"), async (c) => {
      const id = c.req.param("probeId");
      const deleted = isUuid(id)
        ? await db
            .delete(probes)
            .where(and(eq(probes.id, id), eq(probes.workspaceId, c.get("workspace").id)))
            .returning({ id: probes.id })
        : [];
      if (deleted.length === 0) return c.json({ error: "not_found" as const }, 404);
      return c.body(null, 204);
    });
}
