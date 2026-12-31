/** The probe's side of checks: which ones it runs, and what it says about them (ADR 0108). */
import {
  type CheckResult,
  type CheckState,
  isProbeConnected,
  judgeResult,
  type ProbeCheck,
  resolveCheckConfig,
} from "@ratatosk/core";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { checks, probes } from "../db/schema.ts";
import { loadInterfaces } from "../sources/interfaces.ts";
import type { Tx } from "../workspaces/create.ts";

/**
 * Checks without a chosen probe go to the oldest connected one that can, so to exactly one. Targets
 * taken from an interface are filled in here, each time; one that can't be is not handed out.
 */
export async function checksFor(
  tx: Tx,
  workspaceId: string,
  probeId: string,
  now: Date,
): Promise<ProbeCheck[]> {
  const all = await tx
    .select()
    .from(probes)
    .where(eq(probes.workspaceId, workspaceId))
    .orderBy(asc(probes.createdAt), asc(probes.id));
  const fallback = all.find((p) => p.canCheck && isProbeConnected(p.lastSeenAt, now));
  const mine = eq(checks.probeId, probeId);
  const rows = await tx
    .select()
    .from(checks)
    .where(
      and(
        eq(checks.workspaceId, workspaceId),
        fallback?.id === probeId ? or(mine, isNull(checks.probeId)) : mine,
      ),
    );
  const targets = await loadInterfaces(tx, workspaceId);
  const handedOut: ProbeCheck[] = [];
  for (const { id, intervalSeconds, config, deviceId, state, message } of rows) {
    const resolved = resolveCheckConfig(
      config,
      targets.filter((entry) => entry.deviceId === deviceId),
    );
    if (resolved.config) {
      handedOut.push({ id, intervalSeconds, config: resolved.config });
    } else if (state !== null || message !== resolved.missing) {
      // What it last said was about a target that no longer exists.
      await tx
        .update(checks)
        .set({ state: null, failures: 0, message: resolved.missing, lastCheckedAt: null })
        .where(eq(checks.id, id));
    }
  }
  return handedOut;
}

export async function recordResults(
  tx: Tx,
  workspaceId: string,
  results: readonly CheckResult[],
  now: Date,
) {
  if (results.length === 0) return;
  const rows = await tx
    .select()
    .from(checks)
    .where(
      and(
        eq(checks.workspaceId, workspaceId),
        inArray(
          checks.id,
          results.map((result) => result.id),
        ),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const { id, outcome, message } of results) {
    // Deleted in the meantime: nothing to record.
    const check = byId.get(id);
    if (!check) continue;
    const judged = judgeResult(
      { state: check.state as CheckState | null, failures: check.failures },
      outcome,
    );
    byId.set(id, { ...check, ...judged });
    await tx
      .update(checks)
      .set({ ...judged, message, lastCheckedAt: now })
      .where(eq(checks.id, id));
  }
}
