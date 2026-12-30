/** Looks every domain up every five minutes. */
import { DOMAIN_INTERVAL_SECONDS } from "@ratatosk/core";
import type { createBackgroundJobs } from "../jobs.ts";
import { type LookupDeps, lookupAll } from "./lookup.ts";

const QUEUE = "look-up-domains";

export function registerDomainJob(
  jobs: ReturnType<typeof createBackgroundJobs>,
  deps: LookupDeps,
  log: { error(data: object, message: string): void },
  succeeded: () => void,
) {
  const failed = (error: unknown) => log.error({ error }, "looking up a domain failed");
  const run = () => lookupAll(deps, failed).then(succeeded).catch(failed);
  return jobs.register(
    "domains",
    async (boss) => {
      await boss.createQueue(QUEUE, { policy: "exclusive" });
      await boss.work(QUEUE, run);
      await boss.schedule(QUEUE, "*/5 * * * *");
    },
    (scheduled, onStop) => {
      if (!scheduled) return;
      const timer = setInterval(run, DOMAIN_INTERVAL_SECONDS * 1000);
      onStop(() => clearInterval(timer));
    },
  );
}
