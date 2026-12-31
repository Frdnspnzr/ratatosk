/** Domains (GLOSSARY.md, ADR 0113): whether a name still points where it should. */
import type { CheckState } from "./checks.ts";
import { compareAddresses, isAmong } from "./net.ts";

export const DOMAIN_INTERVAL_SECONDS = 300;
/** Without a lookup for this long, a domain is Unknown. */
export const DOMAIN_STALE_SECONDS = 3 * DOMAIN_INTERVAL_SECONDS;
/** Public resolvers, asked for domains that don't name one. */
export const DEFAULT_DNS_RESOLVERS = ["1.1.1.1", "9.9.9.9"] as const;
export const MAX_DOMAINS = 500;

/** What a lookup found. */
export interface DnsAnswer {
  /** A and AAAA records, those behind CNAMEs included. */
  addresses: string[];
  /** The chain of CNAMEs, first one first. */
  cnames: string[];
}

/**
 * Where a domain should point right now: at any of the addresses or into the IPv6 ranges among them,
 * which are those of `device` unless they were entered. `missing` says why that can't be told.
 */
export type ExpectedTarget =
  { addresses: readonly string[]; device?: string } | { cname: string } | { missing: string };

export interface DomainLookup {
  found: DnsAnswer | null;
  /** Why the last lookup got no answer; empty if it did. */
  error: string;
  lookedUpAt: Date | null;
}

const list = (addresses: readonly string[], separator = ", ") =>
  [...addresses].sort(compareAddresses).join(separator);

/**
 * Judged when it is read, not when it was looked up, so a service that moved changes the verdict at
 * once. Every address found must belong to the target; the target may have more (a missing AAAA
 * record is fine).
 */
export function judgeDomain(
  expected: ExpectedTarget,
  { found, error, lookedUpAt }: DomainLookup,
  now: Date,
): { state: CheckState; message: string } {
  const unknown = (message: string) => ({ state: "unknown" as const, message });
  const down = (message: string) => ({ state: "down" as const, message });
  const ok = { state: "ok" as const, message: "" };
  if ("missing" in expected) return unknown(expected.missing);
  if (!lookedUpAt) return unknown("Not looked up yet.");
  if (now.getTime() - lookedUpAt.getTime() > DOMAIN_STALE_SECONDS * 1000) {
    return unknown("No recent lookup.");
  }
  if (error || !found) return unknown(error || "No answer.");
  if ("cname" in expected) {
    if (found.cnames.includes(expected.cname)) return ok;
    const [first] = found.cnames;
    return down(
      first
        ? `Is a CNAME to ${first}, not to ${expected.cname}`
        : `Has no CNAME to ${expected.cname}`,
    );
  }
  if (found.addresses.length === 0) return down("Has no address record");
  const wrong = found.addresses.filter((a) => !isAmong(a, expected.addresses));
  if (wrong.length === 0) return ok;
  const { device } = expected;
  if (device === undefined) {
    return down(`Points at ${list(wrong)} instead of ${list(expected.addresses, " or ")}`);
  }
  return down(
    wrong.length === 1
      ? `Points at ${wrong[0]}, which is not a known address of ${device}`
      : `Points at ${list(wrong)}, which are not known addresses of ${device}`,
  );
}
