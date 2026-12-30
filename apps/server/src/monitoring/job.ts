/** Recomputes statuses once a minute. */
import type { Database } from "../db/client.ts";
import type { createBackgroundJobs } from "../jobs.ts";
import { refreshAllStatuses } from "./status.ts";

const QUEUE = "refresh-statuses";

export function registerStatusJob(
  jobs: ReturnType<typeof createBackgroundJobs>,
  db: Database,
  log: { error(data: object, message: string): void },
  succeeded: () => void = () => {},
) {
  const refresh = () =>
    refreshAllStatuses(db, new Date())
      .then(succeeded)
      .catch((error) => log.error({ error }, "refreshing statuses failed"));
  return jobs.register(
    "statuses",
    async (boss) => {
      await boss.createQueue(QUEUE);
      await boss.work(QUEUE, refresh);
      await boss.schedule(QUEUE, "* * * * *");
    },
    (scheduled, onStop) => {
      if (!scheduled) return;
      const timer = setInterval(refresh, 60_000);
      onStop(() => clearInterval(timer));
    },
  );
}
