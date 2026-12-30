/** Reads every source once a minute and drops metric values that are too old. */
import { SOURCE_INTERVAL_SECONDS } from "@ratatosk/core";
import type { createBackgroundJobs } from "../jobs.ts";
import { pruneMetrics } from "./metrics.ts";
import { type SyncDeps, syncAll } from "./sync.ts";

const QUEUE = "read-sources";

export function registerSourceJob(
  jobs: ReturnType<typeof createBackgroundJobs>,
  deps: SyncDeps,
  log: { error(data: object, message: string): void },
  succeeded: () => void = () => {},
) {
  const failed = (error: unknown) => log.error({ error }, "reading a source failed");
  const run = () =>
    syncAll(deps, failed)
      .then(() => pruneMetrics(deps.db, deps.now()))
      .then(succeeded)
      .catch(failed);
  return jobs.register(
    "sources",
    async (boss) => {
      // One run at a time: a slow one is not doubled up.
      await boss.createQueue(QUEUE, { policy: "exclusive" });
      await boss.work(QUEUE, run);
      await boss.schedule(QUEUE, "* * * * *");
    },
    (scheduled, onStop) => {
      if (!scheduled) return;
      const timer = setInterval(run, SOURCE_INTERVAL_SECONDS * 1000);
      onStop(() => clearInterval(timer));
    },
  );
}
