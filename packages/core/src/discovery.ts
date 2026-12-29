/** Scanning a network (GLOSSARY.md: Discovery, ADR 0107): what the app asks and the probe answers. */
import { formatCidr, parseCidr, parseIp } from "./net.ts";
import type { ProbeInterface } from "./probe.ts";

/** The largest range a probe scans: 1022 hosts. */
export const MAX_SCAN_PREFIX = 22;
/** A scan that hasn't answered after this long has failed. */
export const SCAN_TIMEOUT_SECONDS = 600;
export const MAX_SCAN_HOSTS = 1100;

export interface ScanJob {
  id: string;
  /** IPv4 ranges, e.g. `192.0.2.0/24`. */
  ranges: string[];
}

export interface FoundHost {
  ip: string;
  mac: string;
  hostname: string | null;
}

/**
 * The ranges a probe can scan by ARP: the IPv4 networks of its interfaces that have a MAC address
 * (tunnels have no ARP). Of a network larger than a /22 only the /22 around the probe.
 */
export function scanRanges(interfaces: readonly ProbeInterface[]): string[] {
  const ranges = new Set<string>();
  for (const { mac, addresses } of interfaces) {
    if (!mac) continue;
    for (const entry of addresses) {
      const [address = "", prefix] = entry.split("/");
      if (parseIp(address)?.family !== 4 || Number(prefix) > 30) continue;
      const cidr = parseCidr(`${address}/${Math.max(Number(prefix), MAX_SCAN_PREFIX)}`);
      if (cidr) ranges.add(formatCidr(cidr));
    }
  }
  return [...ranges];
}
