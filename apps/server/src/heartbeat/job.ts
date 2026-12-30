/** Pings once a minute, as long as the other jobs do their work. */
import type { createBackgroundJobs } from "../jobs.ts";
import type { JobHealth } from "../lib/job-health.ts";
import { type PingDeps, pingAll } from "./ping.ts";

const QUEUE = "heartbeat";

export function registerHeartbeatJob(
  jobs: ReturnType<typeof createBackgroundJobs>,
  deps: PingDeps,
  health: JobHealth,
  log: { error(data: object, message: string): void },
) {
  const run = () =>
    pingAll(deps, health.stale()).catch((error) => log.error({ error }, "the heartbeat failed"));
  return jobs.register(
    "heartbeat",
    async (boss) => {
      await boss.createQueue(QUEUE, { policy: "exclusive" });
      await boss.work(QUEUE, run);
      await boss.schedule(QUEUE, "* * * * *");
    },
    (scheduled, onStop) => {
      if (!scheduled) return;
      const timer = setInterval(run, 60_000);
      onStop(() => clearInterval(timer));
    },
  );
}
