/**
 * Scanning by ARP without privileges (ADR 0107): a UDP packet to each address makes the kernel ask
 * "who has it?", and its neighbour table (/proc/net/arp) has the answers.
 */

export interface FoundHost {
  ip: string;
  mac: string;
  hostname: string | null;
}

/** An interface of this machine, as far as scanning cares. */
export interface OwnAddress {
  ip: string;
  mac: string;
  prefix: number;
}

export interface ScanDeps {
  own: () => OwnAddress[];
  /** Sends any packet to the address; failures don't matter. */
  poke: (ips: readonly string[]) => Promise<void>;
  /** The contents of /proc/net/arp. */
  arpTable: () => Promise<string>;
  sleep: (ms: number) => Promise<void>;
  /** Reverse DNS. */
  reverse: (ip: string) => Promise<string | null>;
  /** Names that devices give themselves (mDNS), by address. */
  mdns: (ips: readonly string[]) => Promise<Map<string, string>>;
}

/** The kernel's table holds 1024 entries by default, so not all addresses at once. */
const BATCH = 256;
/** The kernel asks three times, a second apart. */
const ARP_WAIT_MS = 3000;
const LOOKUPS = 32;
/** The app accepts no more. */
const MAX_HOSTS = 1100;

const toNumber = (ip: string) =>
  ip.split(".").reduce((value, part) => value * 256 + Number(part), 0);
const toIp = (value: number) =>
  [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join(".");

function parseRange(range: string): { first: number; size: number; prefix: number } {
  const [ip = "", prefixText] = range.split("/");
  const prefix = Number(prefixText);
  const size = 2 ** (32 - prefix);
  return { first: Math.floor(toNumber(ip) / size) * size, size, prefix };
}

const contains = ({ first, size }: { first: number; size: number }, ip: string) =>
  toNumber(ip) >= first && toNumber(ip) < first + size;

/** Only networks this machine is in, and none larger than a /22: the app can't send it elsewhere. */
export function allowedRange(range: string, own: readonly OwnAddress[]): boolean {
  if (!/^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/.test(range)) return false;
  const parsed = parseRange(range);
  return (
    parsed.prefix >= 22 && parsed.prefix <= 30 && own.some((entry) => contains(parsed, entry.ip))
  );
}

/** Complete entries of /proc/net/arp, as address → MAC address. */
export function parseArpTable(table: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of table.split("\n").slice(1)) {
    const [ip, , flags, mac] = line.trim().split(/\s+/);
    if (!ip || !mac || !(Number(flags) & 0x2) || mac === "00:00:00:00:00:00") continue;
    entries.set(ip, mac.toLowerCase());
  }
  return entries;
}

export async function scan(ranges: readonly string[], deps: ScanDeps): Promise<FoundHost[]> {
  const own = deps.own();
  const refused = ranges.find((range) => !allowedRange(range, own));
  if (refused !== undefined) throw new Error(`This probe doesn't scan ${refused}.`);

  const found = new Map<string, string>();
  for (const range of ranges) {
    const parsed = parseRange(range);
    // Without the network and the broadcast address.
    const hosts = Array.from({ length: parsed.size - 2 }, (_, i) => toIp(parsed.first + i + 1));
    for (let start = 0; start < hosts.length; start += BATCH) {
      await deps.poke(hosts.slice(start, start + BATCH));
      await deps.sleep(ARP_WAIT_MS);
      for (const [ip, mac] of parseArpTable(await deps.arpTable())) {
        if (contains(parsed, ip)) found.set(ip, mac);
      }
    }
    // This machine doesn't ask for itself.
    for (const { ip, mac } of own) if (contains(parsed, ip)) found.set(ip, mac);
  }

  const ips = [...found.keys()].slice(0, MAX_HOSTS);
  const names = await deps.mdns(ips);
  const queue = ips.filter((ip) => !names.has(ip));
  await Promise.all(
    Array.from({ length: LOOKUPS }, async () => {
      for (let ip = queue.pop(); ip !== undefined; ip = queue.pop()) {
        const name = await deps.reverse(ip);
        if (name) names.set(ip, name);
      }
    }),
  );
  return ips.map((ip) => ({
    ip,
    mac: found.get(ip) as string,
    hostname: names.get(ip)?.slice(0, 253) ?? null,
  }));
}
