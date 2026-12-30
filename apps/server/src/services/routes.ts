/** Services (RAT-11): `/api/workspaces/:workspaceId/services`. */
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { devices, domains, serviceStorages, services, storages } from "../db/schema.ts";
import { changeWorkspace, conflict, listNames, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { assertNoCycle } from "../lib/graph.ts";
import { jsonBody } from "../lib/validate.ts";
import type { Tx } from "../workspaces/create.ts";

/** Shown as links, so nothing but web addresses. */
const webUrl = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value), "not a web address");

const serviceInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    hostId: z.uuid().nullable().default(null),
    parentId: z.uuid().nullable().default(null),
    managedById: z.uuid().nullable().default(null),
    urls: z.array(webUrl).max(10).default([]),
    notes: z.string().trim().max(5000).default(""),
    /** The storages it uses; left out: unchanged. */
    storageIds: z.array(z.uuid()).max(100).optional(),
  })
  .refine((value) => (value.hostId === null) !== (value.parentId === null), {
    message: "a service runs either in a host or in another service",
    path: ["hostId"],
  });

async function setStorages(
  tx: Tx,
  workspaceId: string,
  serviceId: string,
  storageIds: readonly string[] | undefined,
) {
  if (!storageIds) return;
  for (const id of storageIds) await findInWorkspace(tx, storages, workspaceId, id, "Storage");
  await tx.delete(serviceStorages).where(eq(serviceStorages.serviceId, serviceId));
  const values = [...new Set(storageIds)].map((storageId) => ({
    workspaceId,
    serviceId,
    storageId,
  }));
  if (values.length > 0) await tx.insert(serviceStorages).values(values);
}

async function assertLinks(
  tx: Tx,
  workspaceId: string,
  input: Omit<z.output<typeof serviceInput>, "storageIds">,
) {
  if (input.hostId) {
    const host = await findInWorkspace(tx, devices, workspaceId, input.hostId, "Device");
    if (!host.roles.includes("server")) {
      throw conflict("role_missing", `${host.name} needs the role server to run services.`);
    }
  }
  for (const id of [input.parentId, input.managedById]) {
    if (id) await findInWorkspace(tx, services, workspaceId, id, "Service");
  }
}

export function serviceRoutes({
  db,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  mw: ReturnType<typeof authMiddleware>;
}) {
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/services",
      requireWorkspaceRole("editor"),
      jsonBody(serviceInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { storageIds, ...input } = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          await assertLinks(tx, workspaceId, input);
          const [row] = await tx
            .insert(services)
            .values({ ...input, workspaceId })
            .returning({ id: services.id });
          const serviceId = (row as { id: string }).id;
          await setStorages(tx, workspaceId, serviceId, storageIds);
          return serviceId;
        });
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/services/:serviceId",
      requireWorkspaceRole("editor"),
      jsonBody(serviceInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const { storageIds, ...input } = c.req.valid("json");
        await changeWorkspace(db, workspaceId, async (tx) => {
          const { id } = await findInWorkspace(
            tx,
            services,
            workspaceId,
            c.req.param("serviceId"),
            "Service",
          );
          if (input.managedById === id) {
            throw conflict("cycle", "A service can't manage itself.");
          }
          await assertLinks(tx, workspaceId, input);
          await tx.update(services).set(input).where(eq(services.id, id));
          await assertNoCycle(tx, workspaceId, [id]);
          await setStorages(tx, workspaceId, id, storageIds);
        });
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/services/:serviceId", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          services,
          workspaceId,
          c.req.param("serviceId"),
          "Service",
        );
        const inside = await tx
          .select({ name: services.name })
          .from(services)
          .where(eq(services.parentId, id))
          .orderBy(services.name);
        if (inside.length > 0) {
          throw conflict("in_use", `${listNames(inside.map((s) => s.name))} run in it.`);
        }
        const expected = await tx
          .select({ name: domains.name })
          .from(domains)
          .where(eq(domains.serviceId, id))
          .orderBy(domains.name);
        if (expected.length > 0) {
          throw conflict(
            "in_use",
            `${listNames(expected.map((d) => d.name))} should point at it. Change that first.`,
          );
        }
        await tx.delete(services).where(eq(services.id, id));
      });
      return c.body(null, 204);
    });
}
