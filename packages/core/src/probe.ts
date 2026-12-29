/** What a probe (GLOSSARY.md) tells the app, and when it counts as connected (ADR 0105). */

/** How often a probe reports. The app tells it, so it can change without updating the probes. */
export const PROBE_REPORT_SECONDS = 5;
/** Without a report for this long, a probe is not connected: many reports may get lost. */
export const PROBE_TIMEOUT_SECONDS = 90;

export interface ProbeInterface {
  /** Name on the probe's host, e.g. `eth0`. */
  name: string;
  /** Lower case with colons; null for interfaces without one (VPN tunnels). */
  mac: string | null;
  /** Addresses with their prefix length, e.g. `192.0.2.10/24`. */
  addresses: string[];
}

export interface ProbeReport {
  /** Tells probes apart; a second one with the same name replaces the first. */
  name: string;
  version: string;
  interfaces: ProbeInterface[];
  /** Missing from probes of older versions, which can't scan. */
  canScan?: boolean;
  /** Missing from probes of older versions, which can't run checks. */
  canCheck?: boolean;
}

export function isProbeConnected(lastSeenAt: Date, now: Date): boolean {
  return now.getTime() - lastSeenAt.getTime() <= PROBE_TIMEOUT_SECONDS * 1000;
}
