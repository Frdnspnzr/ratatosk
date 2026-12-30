/** Looking domains up and keeping what was found: every five minutes, after saving, on request. */
import type { DnsAnswer } from "@ratatosk/core";
import { asc, eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { domains } from "../db/schema.ts";
import { changeWorkspace } from "../lib/domain.ts";
import { refreshStatuses } from "../monitoring/status.ts";
import { DnsError, type DnsLookup } from "./resolve.ts";

export interface LookupDeps {
  db: Database;
  dns: DnsLookup;
  now: () => Date;
}

const PARALLEL = 8;

export async function lookupDomain({ db, dns, now }: LookupDeps, id: string) {
  const [domain] = await db.select().from(domains).where(eq(domains.id, id));
  if (!domain) return;
  let result: { found: DnsAnswer | null; error: string };
  try {
    result = { found: await dns(domain.name, domain.resolver), error: "" };
  } catch (error) {
    if (!(error instanceof DnsError)) throw error;
    result = { found: null, error: error.message };
  }
  await changeWorkspace(db, domain.workspaceId, async (tx) => {
    // Changed while it was asked: the answer is about another question.
    const [current] = await tx.select().from(domains).where(eq(domains.id, id));
    if (current?.name !== domain.name || current.resolver !== domain.resolver) return;
    await tx
      .update(domains)
      .set({ ...result, lookedUpAt: now(), updatedAt: current.updatedAt })
      .where(eq(domains.id, id));
  });
  await refreshStatuses(db, domain.workspaceId, now());
}

export async function lookupAll(deps: LookupDeps, onError: (error: unknown) => void) {
  const rows = await deps.db.select({ id: domains.id }).from(domains).orderBy(asc(domains.id));
  for (let i = 0; i < rows.length; i += PARALLEL) {
    await Promise.all(
      rows.slice(i, i + PARALLEL).map(({ id }) => lookupDomain(deps, id).catch(onError)),
    );
  }
}
