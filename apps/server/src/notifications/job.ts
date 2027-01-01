/** Notifies once a minute what has become due, and retries what couldn't be sent. */
import type { createBackgroundJobs } from "../jobs.ts";
import { type NotifyDeps, notifyAll } from "./run.ts";

const QUEUE = "send-notifications";

export function registerNotificationJob(
  jobs: ReturnType<typeof createBackgroundJobs>,
  deps: NotifyDeps,
  log: { error(data: object, message: string): void },
  succeeded: () => void = () => {},
) {
  const failed = (error: unknown) => log.error({ error }, "notifying failed");
  let running = false;
  const run = async () => {
    // One run at a time, or a message would be sent twice.
    if (running) return;
    running = true;
    try {
      await notifyAll(deps, failed);
      succeeded();
    } catch (error) {
      failed(error);
    } finally {
      running = false;
    }
  };
  return jobs.register(
    "notifications",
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
