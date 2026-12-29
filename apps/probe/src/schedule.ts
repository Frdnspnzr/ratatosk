/** Which of the app's checks are due. Kept in memory: after a restart they all run once. */
import type { CheckResult, ProbeCheck } from "@ratatosk/core";
import type { Answer } from "./checks.ts";

const AT_ONCE = 16;

export class Schedule {
  readonly #run: (check: ProbeCheck) => Promise<Answer>;
  readonly #send: (results: CheckResult[]) => Promise<void>;
  readonly #now: () => number;
  /** When each check last started. */
  readonly #started = new Map<string, number>();
  readonly #running = new Set<string>();
  readonly #rounds = new Set<Promise<void>>();

  constructor(options: {
    run: (check: ProbeCheck) => Promise<Answer>;
    send: (results: CheckResult[]) => Promise<void>;
    now?: () => number;
  }) {
    this.#run = options.run;
    this.#send = options.send;
    this.#now = options.now ?? Date.now;
  }

  /** Starts what is due in the background and forgets checks that are gone. */
  tick(checks: readonly ProbeCheck[]) {
    const now = this.#now();
    const known = new Set(checks.map((check) => check.id));
    for (const id of this.#started.keys()) if (!known.has(id)) this.#started.delete(id);
    const due = checks.filter((check) => {
      const last = this.#started.get(check.id);
      return (
        !this.#running.has(check.id) &&
        (last === undefined || now - last >= check.intervalSeconds * 1000)
      );
    });
    if (due.length === 0) return;
    for (const check of due) {
      this.#started.set(check.id, now);
      this.#running.add(check.id);
    }
    const round = this.#round(due).finally(() => this.#rounds.delete(round));
    this.#rounds.add(round);
  }

  async idle() {
    await Promise.all(this.#rounds);
  }

  async #round(due: ProbeCheck[]) {
    const queue = [...due];
    const results: CheckResult[] = [];
    await Promise.all(
      Array.from({ length: AT_ONCE }, async () => {
        for (let check = queue.shift(); check; check = queue.shift()) {
          results.push({ id: check.id, ...(await this.#run(check)) });
          this.#running.delete(check.id);
        }
      }),
    );
    await this.#send(results);
  }
}
