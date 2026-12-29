/**
 * The probe's side of the connection (ADR 0105): it reports to the app and does what the answer
 * says. The app never connects to the probe, so it opens no port.
 */
import type { CheckResult, ProbeCheck, ProbeReport, ScanJob } from "@ratatosk/core";
import type { Answer } from "./checks.ts";
import type { FoundHost } from "./scan.ts";
import { Schedule } from "./schedule.ts";

export interface ProbeOptions {
  /** Where the app answers, e.g. http://127.0.0.1:3000. */
  appUrl: string;
  token: string;
  /** Called for every report, since addresses change. */
  report: () => ProbeReport;
  fetch: typeof fetch;
  log: (message: string) => void;
  /** Scans the ranges; without it the probe says it can't. */
  scan?: (ranges: string[]) => Promise<FoundHost[]>;
  /** Runs one check; without it the probe says it can't. */
  check?: (check: ProbeCheck) => Promise<Answer>;
}

/** Until the app says otherwise, and after a failure. */
const DEFAULT_INTERVAL_SECONDS = 30;
const REQUEST_TIMEOUT_MS = 10_000;

export class Probe {
  readonly #options: ProbeOptions;
  readonly #base: string;
  readonly #url: string;
  #scanning: Promise<void> | undefined;
  readonly #schedule: Schedule | undefined;
  /** The last logged state, so an outage is one line and not one per attempt. */
  #state = "";

  constructor(options: ProbeOptions) {
    this.#options = options;
    this.#base = `${options.appUrl.replace(/\/+$/, "")}/api/probe`;
    this.#url = `${this.#base}/report`;
    const { check } = options;
    this.#schedule =
      check && new Schedule({ run: check, send: (results) => this.#sendResults(results) });
  }

  /** Reports once; never throws. Returns the seconds until the next report. */
  async report(): Promise<number> {
    const { report, scan } = this.#options;
    try {
      const res = await this.#post(this.#url, {
        ...report(),
        canScan: !!scan,
        canCheck: !!this.#schedule,
      });
      if (!res.ok) {
        await res.body?.cancel();
        this.#log(explain(res.status, this.#url));
        return DEFAULT_INTERVAL_SECONDS;
      }
      const answer = (await res.json()) as {
        nextReportSeconds?: unknown;
        scan?: ScanJob;
        checks?: ProbeCheck[];
      };
      const { nextReportSeconds } = answer;
      this.#log(`Connected to ${this.#options.appUrl}`);
      if (answer.checks) this.#schedule?.tick(answer.checks);
      // In the background: reports go on while it runs.
      if (answer.scan && !this.#scanning) {
        this.#scanning = this.#scan(answer.scan).finally(() => {
          this.#scanning = undefined;
        });
      }
      return typeof nextReportSeconds === "number" && nextReportSeconds >= 1
        ? Math.min(nextReportSeconds, 3600)
        : DEFAULT_INTERVAL_SECONDS;
    } catch (error) {
      this.#log(`Can't reach ${this.#url}: ${reason(error)}. Still trying.`);
      return DEFAULT_INTERVAL_SECONDS;
    }
  }

  /** Resolves once no scan and no check is running. */
  async idle(): Promise<void> {
    await this.#scanning;
    await this.#schedule?.idle();
  }

  async #sendResults(results: CheckResult[]) {
    try {
      const res = await this.#post(`${this.#base}/results`, { results });
      await res.body?.cancel();
      if (!res.ok) {
        this.#options.log(`The app didn't take the check results (status ${res.status})`);
      }
    } catch (error) {
      this.#options.log(`Couldn't send the check results: ${reason(error)}`);
    }
  }

  #post(url: string, body: unknown) {
    const { token, fetch } = this.#options;
    return fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      // Don't carry the token to wherever a redirect points.
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  }

  async #scan(job: ScanJob) {
    const { scan, report, log } = this.#options;
    if (!scan) return;
    log(`Scanning ${job.ranges.join(", ")}`);
    let result: { hosts: FoundHost[]; error?: string };
    try {
      result = { hosts: await scan(job.ranges) };
      log(`Found ${result.hosts.length} hosts`);
    } catch (error) {
      result = { hosts: [], error: reason(error).slice(0, 500) };
      log(`The scan failed: ${result.error}`);
    }
    try {
      const url = `${this.#base}/scans/${encodeURIComponent(job.id)}`;
      const res = await this.#post(url, { name: report().name, ...result });
      await res.body?.cancel();
      if (!res.ok) log(`The app didn't take the scan's result (status ${res.status})`);
    } catch (error) {
      log(`Couldn't send the scan's result: ${reason(error)}`);
    }
  }

  #log(state: string) {
    if (state === this.#state) return;
    this.#state = state;
    this.#options.log(state);
  }
}

function explain(status: number, url: string): string {
  switch (status) {
    case 401:
      return "The app refused the token: PROBE_TOKEN must be the same for the app and the probe.";
    case 404:
      return `Nothing for probes at ${url}: check PROBE_APP_URL, and that the app has a PROBE_TOKEN.`;
    case 503:
      return "The app is not set up yet: waiting for its first account.";
    default:
      return `The app answered with status ${status}. Still trying.`;
  }
}

/** `fetch` hides the interesting part ("ECONNREFUSED …") in the cause. */
function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const { cause } = error;
  return cause instanceof Error && cause.message ? cause.message : error.message;
}
