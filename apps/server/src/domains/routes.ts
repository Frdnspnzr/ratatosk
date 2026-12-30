/**
 * Domains (RAT-26): `/api/workspaces/:workspaceId/domains`. Only owners set them up, because they
 * say which resolver the app sends requests to (docs/architecture.md).
 */
import { MAX_DOMAINS, normalizeIp } from "@ratatosk/core";
import { count, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { authMiddleware, SessionEnv } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { devices, domains, services } from "../db/schema.ts";
import { changeWorkspace, conflict, refusals } from "../lib/domain.ts";
import { findInWorkspace } from "../lib/find.ts";
import { jsonBody } from "../lib/validate.ts";
import { refreshStatuses } from "../monitoring/status.ts";
import type { Tx } from "../workspaces/create.ts";
import { lookupDomain } from "./lookup.ts";
import { normalizeDomainName } from "./name.ts";
import type { DnsLookup } from "./resolve.ts";

/** Normalizes with `read`, refusing what it can't. */
const normalized = (read: (text: string) => string | null, what: string) =>
  z
    .string()
    .max(300)
    .transform((value, context) => {
      const result = read(value);
      if (result !== null) return result;
      context.addIssue({ code: "custom", message: `not ${what}` });
      return z.NEVER;
    });

const name = normalized(normalizeDomainName, "a DNS name");
const address = normalized(normalizeIp, "an IP address");

const domainInput = z.object({
  name,
  expectation: z.discriminatedUnion("type", [
    z.object({ type: z.literal("service"), serviceId: z.uuid() }),
    z.object({ type: z.literal("device"), deviceId: z.uuid() }),
    z.object({ type: z.literal("addresses"), addresses: z.array(address).min(1).max(20) }),
    z.object({ type: z.literal("cname"), cname: name }),
  ]),
  resolver: address.nullable().default(null),
  notes: z.string().trim().max(5000).default(""),
});

async function columnsOf(tx: Tx, workspaceId: string, input: z.output<typeof domainInput>) {
  const { expectation, ...rest } = input;
  const values = {
    ...rest,
    serviceId: null as string | null,
    deviceId: null as string | null,
    addresses: [] as string[],
    cname: "",
  };
  if (expectation.type === "service") {
    const { serviceId } = expectation;
    await findInWorkspace(tx, services, workspaceId, serviceId, "Service");
    values.serviceId = serviceId;
  } else if (expectation.type === "device") {
    const { deviceId } = expectation;
    await findInWorkspace(tx, devices, workspaceId, deviceId, "Device");
    values.deviceId = deviceId;
  } else if (expectation.type === "addresses") {
    values.addresses = [...new Set(expectation.addresses)];
  } else {
    values.cname = expectation.cname;
  }
  return values;
}

async function assertFree(
  tx: Tx,
  workspaceId: string,
  input: { name: string; resolver: string | null },
  self?: string,
) {
  const rows = await tx.select().from(domains).where(eq(domains.workspaceId, workspaceId));
  const same = rows.some(
    (d) => d.id !== self && d.name === input.name && d.resolver === input.resolver,
  );
  if (same) throw conflict("exists", `${input.name} is watched already.`);
}

export function domainRoutes({
  db,
  now,
  dns,
  mw: { requireWorkspaceRole },
}: {
  db: Database;
  now: () => Date;
  dns: DnsLookup;
  mw: ReturnType<typeof authMiddleware>;
}) {
  const lookup = (id: string) => lookupDomain({ db, dns, now }, id);
  return new Hono<SessionEnv>()
    .onError(refusals)
    .post(
      "/:workspaceId/domains",
      requireWorkspaceRole("owner"),
      jsonBody(domainInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          const values = await columnsOf(tx, workspaceId, input);
          await assertFree(tx, workspaceId, values);
          const [existing] = await tx
            .select({ n: count() })
            .from(domains)
            .where(eq(domains.workspaceId, workspaceId));
          if ((existing?.n ?? 0) >= MAX_DOMAINS) {
            throw conflict("too_many", `There can be ${MAX_DOMAINS} domains.`);
          }
          const [row] = await tx
            .insert(domains)
            .values({ ...values, workspaceId })
            .returning({ id: domains.id });
          return (row as { id: string }).id;
        });
        await lookup(id);
        return c.json({ id }, 201);
      },
    )
    .put(
      "/:workspaceId/domains/:domainId",
      requireWorkspaceRole("owner"),
      jsonBody(domainInput),
      async (c) => {
        const workspaceId = c.get("workspace").id;
        const input = c.req.valid("json");
        const id = await changeWorkspace(db, workspaceId, async (tx) => {
          const current = await findInWorkspace(
            tx,
            domains,
            workspaceId,
            c.req.param("domainId"),
            "Domain",
          );
          const values = await columnsOf(tx, workspaceId, input);
          await assertFree(tx, workspaceId, values, current.id);
          const asked = current.name === values.name && current.resolver === values.resolver;
          await tx
            .update(domains)
            // Another question: what was found no longer counts.
            .set({ ...values, ...(!asked && { found: null, error: "", lookedUpAt: null }) })
            .where(eq(domains.id, current.id));
          return current.id;
        });
        await lookup(id);
        return c.body(null, 204);
      },
    )
    .delete("/:workspaceId/domains/:domainId", requireWorkspaceRole("owner"), async (c) => {
      const workspaceId = c.get("workspace").id;
      await changeWorkspace(db, workspaceId, async (tx) => {
        const { id } = await findInWorkspace(
          tx,
          domains,
          workspaceId,
          c.req.param("domainId"),
          "Domain",
        );
        await tx.delete(domains).where(eq(domains.id, id));
      });
      await refreshStatuses(db, workspaceId, now());
      return c.body(null, 204);
    })
    .post("/:workspaceId/domains/:domainId/lookup", requireWorkspaceRole("editor"), async (c) => {
      const workspaceId = c.get("workspace").id;
      const { id } = await findInWorkspace(
        db as unknown as Tx,
        domains,
        workspaceId,
        c.req.param("domainId"),
        "Domain",
      );
      await lookup(id);
      return c.body(null, 204);
    });
}
