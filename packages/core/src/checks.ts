/** Checks (GLOSSARY.md, ADR 0108): what is asked, what comes back and when that counts. */

export const CHECK_TYPES = ["ping", "tcp", "http"] as const;
export type CheckType = (typeof CHECK_TYPES)[number];

export type CheckConfig =
  | { type: "ping"; host: string }
  | { type: "tcp"; host: string; port: number }
  | {
      type: "http";
      url: string;
      /** Null: any 2xx, after following redirects. */
      expectedStatus: number | null;
      /** Has to appear in the answer; empty: don't look. */
      text: string;
      /** For self-signed certificates. */
      ignoreCertificate: boolean;
      /** Warn this many days before the certificate ends; 0 never, unset the default. */
      certificateWarningDays?: number | undefined;
    };

/** `unknown`: the probe couldn't ask, which says nothing about the thing. */
export type CheckOutcome = "ok" | "warning" | "failed" | "unknown";
/** What a check says after its results were judged. */
export type CheckState = "ok" | "warning" | "down" | "unknown";

export interface ProbeCheck {
  id: string;
  intervalSeconds: number;
  config: CheckConfig;
}

export interface CheckResult {
  id: string;
  outcome: CheckOutcome;
  message: string;
}

export const DEFAULT_CHECK_INTERVAL_SECONDS = 60;
export const MIN_CHECK_INTERVAL_SECONDS = 10;
export const FAILURES_UNTIL_DOWN = 3;
export const CERTIFICATE_WARNING_DAYS = 14;
export const MAX_CHECKS = 500;

/** A host name or IP address that can safely be an argument of a command. */
export const isCheckHost = (host: string) =>
  host.length <= 253 && /^[a-z0-9_:][a-z0-9._:-]*$/i.test(host);

export interface CheckMemory {
  state: CheckState | null;
  failures: number;
}

/** Down only after three failures in a row; until then the check says what it said before. */
export function judgeResult(before: CheckMemory, outcome: CheckOutcome): CheckMemory {
  if (outcome !== "failed") return { state: outcome, failures: 0 };
  const failures = Math.min(before.failures + 1, FAILURES_UNTIL_DOWN);
  return { state: failures >= FAILURES_UNTIL_DOWN ? "down" : before.state, failures };
}

/**
 * The state as it counts now: without a recent result (the probe is gone) it is unknown, never
 * down and never fine.
 */
export function currentState(
  check: { state: CheckState | null; lastCheckedAt: Date | null; intervalSeconds: number },
  now: Date,
): CheckState {
  const { state, lastCheckedAt, intervalSeconds } = check;
  if (!state || !lastCheckedAt) return "unknown";
  const age = (now.getTime() - lastCheckedAt.getTime()) / 1000;
  return age > Math.max(3 * intervalSeconds, 180) ? "unknown" : state;
}
