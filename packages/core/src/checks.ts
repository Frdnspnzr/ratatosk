/** Checks (GLOSSARY.md, ADR 0108): what is asked, what comes back and when that counts. */
import { isAddressRange, isIpv6 } from "./net.ts";

export const CHECK_TYPES = ["ping", "tcp", "http"] as const;
export type CheckType = (typeof CHECK_TYPES)[number];

interface HttpOptions {
  /** Null: any 2xx, after following redirects. */
  expectedStatus: number | null;
  /** Has to appear in the answer; empty: don't look. */
  text: string;
  /** For self-signed certificates. */
  ignoreCertificate: boolean;
  /** Warn this many days before the certificate ends; 0 never, unset the default. */
  certificateWarningDays?: number | undefined;
}

/** A target taken from an interface of the checked device, so it follows when that changes. */
export interface InterfaceRef {
  interfaceId: string;
  use: "address" | "hostname";
}
export interface InterfaceUrl extends InterfaceRef {
  scheme: "http" | "https";
  /** Null: the scheme's own. */
  port: number | null;
  path: string;
}

/** A check with every target filled in: what the probe gets. */
export type ProbeCheckConfig =
  | { type: "ping"; host: string }
  | { type: "tcp"; host: string; port: number }
  | ({ type: "http"; url: string } & HttpOptions);

/** A check as it is set up: each target is typed in or taken from an interface. */
export type CheckConfig =
  | { type: "ping"; host: string | InterfaceRef }
  | { type: "tcp"; host: string | InterfaceRef; port: number }
  | ({ type: "http"; url: string | InterfaceUrl } & HttpOptions);

export interface TargetInterface {
  id: string;
  hostname: string;
  addresses: readonly { address: string }[];
}

export function interfaceRefOf(config: CheckConfig): InterfaceRef | null {
  const target = config.type === "http" ? config.url : config.host;
  return typeof target === "string" ? null : target;
}

/** The address a check takes from an interface: IPv4 if there is one. */
export function targetAddress({ addresses }: TargetInterface): string | undefined {
  // A range names no single address to ask.
  const single = addresses.filter((a) => !isAddressRange(a.address));
  return (single.find((a) => !isIpv6(a.address)) ?? single[0])?.address;
}

/** Fills in what comes from an interface; `missing` says why that isn't possible. */
export function resolveCheckConfig(
  config: CheckConfig,
  interfaces: readonly TargetInterface[],
): { config: ProbeCheckConfig; missing?: never } | { config?: never; missing: string } {
  const ref = interfaceRefOf(config);
  if (!ref) return { config: config as ProbeCheckConfig };
  const entry = interfaces.find((i) => i.id === ref.interfaceId);
  if (!entry) return { missing: "The interface is gone." };
  const host = ref.use === "hostname" ? entry.hostname : targetAddress(entry);
  const what = ref.use === "hostname" ? "host name" : "IP address";
  if (!host) return { missing: `The interface has no ${what}.` };
  // Also keeps free text from becoming an option of a command.
  if (!isCheckHost(host)) return { missing: `The interface's ${what} can't be checked.` };
  if (config.type !== "http") return { config: { ...config, host } };
  const { scheme, port, path } = config.url as InterfaceUrl;
  const authority = `${host.includes(":") ? `[${host}]` : host}${port ? `:${port}` : ""}`;
  return { config: { ...config, url: `${scheme}://${authority}/${path.replace(/^\//, "")}` } };
}

/** `unknown`: the probe couldn't ask, which says nothing about the thing. */
export type CheckOutcome = "ok" | "warning" | "failed" | "unknown";
/** What a check says after its results were judged. */
export type CheckState = "ok" | "warning" | "down" | "unknown";

export interface ProbeCheck {
  id: string;
  intervalSeconds: number;
  config: ProbeCheckConfig;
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
