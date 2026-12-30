/** Telling a Healthchecks address that Ratatosk is alive (RAT-27). */
import { eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { heartbeats } from "../db/schema.ts";

export interface PingDeps {
  db: Database;
  fetch: typeof fetch;
  now: () => Date;
}

const TIMEOUT_MS = 10_000;

/** Why it didn't work; empty if it did. The address is a secret and stays out of it. */
async function request(fetch: PingDeps["fetch"], url: string): Promise<string> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    await res.body?.cancel();
    return res.ok ? "" : `The address answered ${res.status}.`;
  } catch {
    return "The address couldn't be reached.";
  }
}

export async function ping({ db, fetch, now }: PingDeps, workspaceId: string, url: string) {
  const error = await request(fetch, url);
  await db
    .update(heartbeats)
    .set({ error, ...(!error && { lastPingAt: now() }) })
    .where(eq(heartbeats.workspaceId, workspaceId));
}

/**
 * Every configured address, unless a background job is stuck: then staying silent is what makes
 * Healthchecks raise the alarm. Reading the addresses already needs the database.
 */
export async function pingAll(deps: PingDeps, stale: readonly string[]) {
  const rows = await deps.db.select().from(heartbeats);
  if (stale.length > 0) {
    const error = `Not pinging: the job for ${stale.join(" and ")} hasn't run lately.`;
    await deps.db.update(heartbeats).set({ error });
    return;
  }
  await Promise.all(rows.map((row) => ping(deps, row.workspaceId, row.url)));
}
