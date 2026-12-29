/**
 * Checks (RTK-12): `/api/workspaces/:workspaceId/checks`. Only owners set them up, because they
 * make the probe send requests into the network (docs/architecture.md).
 */
import {
  DEFAULT_CHECK_INTERVAL_SECONDS,
  isCheckHost,
  MAX_CHECKS,
  MIN_CHECK_INTERVAL_SECONDS,
} from "@ratatosk/core";
import { count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { checks, devices, probes, services } from "../db/schema.ts";
import { changeWorkspace, conflict, notFound, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { isUuid } from "../lib/uuid.ts";
import { jsonBody } from "../lib/validate.ts";
import type { Tx } from "../workspaces/create.ts";

const host = z.string().trim().refine(isCheckHost, "not a host name or IP address");

const config = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping"), host }),
  z.object({ type: z.literal("tcp"), host, port: z.number().int().min(1).max(65535) }),
  z.object({
    type: z.literal("http"),
    url: z
      .string()
      .trim()
      .max(2000)
      .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), "not a web address"),
    expectedStatus: z.number().int().min(100).max(599).nullable().default(null),
    text: z.string().max(200).default(""),
    ignoreCertificate: z.boolean().default(false),
    certificateWarningDays: z.number().int().min(0).max(365).optional(),
  }),
]);

const checkInput = z
  .object({
    deviceId: z.uuid().nullable().default(null),
    serviceId: z.uuid().nullable().default(null),
    probeId: z.uuid().nullable().default(null),
    intervalSeconds: z
      .number()
      .int()
      .min(MIN_CHECK_INTERVAL_SECONDS)
      .max(86_400)
      .default(DEFAULT_CHECK_INTERVAL_SECONDS),
    config,
  })
  .refine((value) => (value.deviceId === null) !== (value.serviceId === null), {
    message: "a check is about a device or a service",
    path: ["deviceId"],
  });

async function assertTarget(tx: Tx, workspaceId: string, input: z.output<typeof checkInput>) {
  if (input.serviceId) {
    await findInWorkspace(tx, services, workspaceId, input.serviceId, "Service");
  }
  if (input.deviceId) {
    const device = await findInWorkspace(tx, devices, workspaceId, input.deviceId, "Device");
    if (device.roles.length === 1 && device.roles[0] === "client") {
      throw conflict("client_only", "A device that is only a client is not monitored.");
    }
  }
  if (input.probeId) {
    const rows = await tx
      .select({ id: probes.id })
      .from(probes)
      .where(eq(probes.workspaceId, workspaceId));
    if (!rows.some((probe) => probe.id === input.probeId)) throw notFound("Probe");
  }
}

async function findCheck(tx: Tx, workspaceId: string, id: string) {
  const [row] = isUuid(id) ? await tx.select().from(checks).where(eq(checks.id, id)) : [];
  if (!row || row.workspaceId !== workspaceId) throw notFound("Check");
  return row;
}

export function checkRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/checks",
      requireWorkspaceRole("owner"),
      jsonBody(checkInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          await assertTarget(tx, workspaceId, input);
          const [existing] = await tx
            .select({ n: count() })
            .from(checks)
            .where(eq(checks.workspaceId, workspaceId));
          if ((existing?.n ?? 0) >= MAX_CHECKS) {
            throw conflict("too_many", `There can be ${MAX_CHECKS} checks.`);
          }
          const [row] = await tx
            .insert(checks)
            .values({ ...input, workspaceId })
            .returning({ id: checks.id });
          return (row as { id: string }).id;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/checks/:checkId",
      requireWorkspaceRole("owner"),
      jsonBody(checkInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findCheck(tx, workspaceId, c.req.param("checkId"));
          await assertTarget(tx, workspaceId, input);
          // What it asks may have changed, so what it said no longer counts.
          await tx
            .update(checks)
            .set({ ...input, state: null, failures: 0, message: "", lastCheckedAt: null })
            .where(eq(checks.id, id));
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/checks/:checkId", requireWorkspaceRole("owner"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findCheck(tx, workspaceId, c.req.param("checkId"));
        await tx.delete(checks).where(eq(checks.id, id));
      });
      return c.body(null, 204);
    });
}
