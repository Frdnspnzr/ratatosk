/** Whether the background jobs still get their work done; the heartbeat only pings if so. */
export function createJobHealth(now: () => Date = () => new Date()) {
  const jobs = new Map<string, { maxAgeMs: number; at: number }>();
  return {
    /** Watches a job from now on; call the result after each successful run. */
    watch(name: string, maxAgeSeconds: number) {
      const job = { maxAgeMs: maxAgeSeconds * 1000, at: now().getTime() };
      jobs.set(name, job);
      return () => {
        job.at = now().getTime();
      };
    },
    /** The jobs that haven't succeeded for too long. */
    stale(): string[] {
      const at = now().getTime();
      return [...jobs].flatMap(([name, job]) => (at - job.at > job.maxAgeMs ? name : []));
    },
  };
}

export type JobHealth = ReturnType<typeof createJobHealth>;
