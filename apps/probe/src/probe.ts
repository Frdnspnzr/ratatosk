/**
 * The probe's side of the connection (ADR 0105): it reports to the app and does what the answer
 * says. The app never connects to the probe, so it opens no port.
 */
import type { ProbeReport } from "@ratatosk/core";

export interface ProbeOptions {
  /** Where the app answers, e.g. http://127.0.0.1:3000. */
  appUrl: string;
  token: string;
  /** Called for every report, since addresses change. */
  report: () => ProbeReport;
  fetch: typeof fetch;
  log: (message: string) => void;
}

/** Until the app says otherwise, and after a failure. */
const DEFAULT_INTERVAL_SECONDS = 30;
const REQUEST_TIMEOUT_MS = 10_000;

export class Probe {
  readonly #options: ProbeOptions;
  readonly #url: string;
  /** The last logged state, so an outage is one line and not one per attempt. */
  #state = "";

  constructor(options: ProbeOptions) {
    this.#options = options;
    this.#url = `${options.appUrl.replace(/\/+$/, "")}/api/probe/report`;
  }

  /** Reports once; never throws. Returns the seconds until the next report. */
  async report(): Promise<number> {
    const { token, report, fetch } = this.#options;
    try {
      const res = await fetch(this.#url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(report()),
        // Don't carry the token to wherever a redirect points.
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) {
        await res.body?.cancel();
        this.#log(explain(res.status, this.#url));
        return DEFAULT_INTERVAL_SECONDS;
      }
      const { nextReportSeconds } = (await res.json()) as { nextReportSeconds?: unknown };
      this.#log(`Connected to ${this.#options.appUrl}`);
      return typeof nextReportSeconds === "number" && nextReportSeconds >= 1
        ? Math.min(nextReportSeconds, 3600)
        : DEFAULT_INTERVAL_SECONDS;
    } catch (error) {
      this.#log(`Can't reach ${this.#url}: ${reason(error)}. Still trying.`);
      return DEFAULT_INTERVAL_SECONDS;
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
