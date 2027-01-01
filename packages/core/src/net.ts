/** IP addresses, CIDR ranges and MAC addresses. No dependencies: shared by server and web app. */

export interface Ip {
  family: 4 | 6;
  value: bigint;
}

function parseIpv4(text: string): bigint | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255) return null;
    value = (value << 8n) | BigInt(part);
  }
  return value;
}

function parseIpv6(text: string): bigint | null {
  let source = text;
  // An embedded IPv4 address ("::ffff:192.0.2.1") is two groups.
  const embedded = source.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (embedded) {
    const v4 = parseIpv4(embedded[2] as string);
    if (v4 === null) return null;
    source = `${embedded[1]}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const halves = source.split("::");
  if (halves.length > 2) return null;
  const groups = (half: string) => (half === "" ? [] : half.split(":"));
  const head = groups(halves[0] as string);
  const tail = halves.length === 2 ? groups(halves[1] as string) : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  let value = 0n;
  for (const group of [...head, ...Array<string>(missing).fill("0"), ...tail]) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    value = (value << 16n) | BigInt(`0x${group}`);
  }
  return value;
}

export function parseIp(text: string): Ip | null {
  if (text.includes(":")) {
    const value = parseIpv6(text);
    return value === null ? null : { family: 6, value };
  }
  const value = parseIpv4(text);
  return value === null ? null : { family: 4, value };
}

const BITS = { 4: 32, 6: 128 } as const;

/** Canonical text: dotted quad, or IPv6 as RFC 5952 writes it. */
export function formatIp({ family, value }: Ip): string {
  if (family === 4) {
    return [24n, 16n, 8n, 0n].map((shift) => String((value >> shift) & 255n)).join(".");
  }
  const groups = Array.from({ length: 8 }, (_, i) =>
    ((value >> BigInt(112 - 16 * i)) & 0xffffn).toString(16),
  );
  // The longest run of at least two zero groups becomes "::".
  let best = { start: -1, length: 1 };
  for (let i = 0; i < 8; i++) {
    let length = 0;
    while (groups[i + length] === "0") length++;
    if (length > best.length) best = { start: i, length };
  }
  if (best.start < 0) return groups.join(":");
  return `${groups.slice(0, best.start).join(":")}::${groups.slice(best.start + best.length).join(":")}`;
}

export function normalizeIp(text: string): string | null {
  const ip = parseIp(text.trim());
  return ip && formatIp(ip);
}

export interface Cidr extends Ip {
  prefix: number;
}

/** Parses `address/prefix`; the returned value is the network's first address. */
export function parseCidr(text: string): Cidr | null {
  const [address, prefixText, ...rest] = text.trim().split("/");
  if (rest.length > 0 || !/^\d{1,3}$/.test(prefixText ?? "")) return null;
  const ip = parseIp(address as string);
  if (!ip) return null;
  const prefix = Number(prefixText);
  const bits = BITS[ip.family];
  if (prefix > bits) return null;
  const host = BigInt(bits - prefix);
  return { family: ip.family, prefix, value: (ip.value >> host) << host };
}

export const formatCidr = (cidr: Cidr) => `${formatIp(cidr)}/${cidr.prefix}`;

/** Whether what an interface has is a whole IPv6 range instead of one address (ADR 0114). */
export const isAddressRange = (address: string) => address.includes("/");

export const isIpv6 = (address: string) => address.includes(":");

/**
 * What an interface can have, in its canonical spelling: an address or an IPv6 range. An address
 * with the size of its network, like `2001:db8::1/64`, is that address.
 */
export function normalizeInterfaceAddress(text: string): string | null {
  if (!isAddressRange(text)) return normalizeIp(text);
  const cidr = parseCidr(text);
  const address = normalizeIp(text.split("/")[0] as string);
  if (!cidr || !address || cidr.family !== 6) return null;
  return cidr.prefix === 128 || address !== formatIp(cidr) ? address : formatCidr(cidr);
}

export function cidrContains(cidr: Cidr, ip: Ip): boolean {
  if (cidr.family !== ip.family) return false;
  const host = BigInt(BITS[cidr.family] - cidr.prefix);
  return ip.value >> host === cidr.value >> host;
}

/** How many addresses a range has. */
export const cidrSize = ({ family, prefix }: Cidr) => 1n << BigInt(BITS[family] - prefix);

/** Addresses from one to another, both included: what a DHCP server hands out. */
export interface AddressSpan {
  family: 4 | 6;
  start: bigint;
  end: bigint;
}

/** Parses `192.0.2.100-192.0.2.199`, or short `192.0.2.100-199`. */
export function parseAddressSpan(text: string): AddressSpan | null {
  const [from, to, ...rest] = text.split(/[-–]/).map((part) => part.trim());
  const first = parseIp(from ?? "");
  if (!first || !to || rest.length > 0) return null;
  const last =
    first.family === 4 && /^\d{1,3}$/.test(to)
      ? parseIp((from as string).replace(/\d+$/, to))
      : parseIp(to);
  if (!last || last.family !== first.family || last.value < first.value) return null;
  return { family: first.family, start: first.value, end: last.value };
}

export const formatAddressSpan = ({ family, start, end }: AddressSpan) =>
  `${formatIp({ family, value: start })}-${formatIp({ family, value: end })}`;

/** Whether a span lies completely in one of these ranges. */
export const spanInRanges = ({ family, start, end }: AddressSpan, ranges: readonly string[]) =>
  ranges.some((range) => {
    const cidr = parseCidr(range);
    return (
      cidr !== null &&
      cidrContains(cidr, { family, value: start }) &&
      cidrContains(cidr, { family, value: end })
    );
  });

export function inRanges(address: string, ranges: readonly string[]): boolean {
  const ip = parseIp(address);
  if (!ip) return false;
  return ranges.some((range) => {
    const cidr = parseCidr(range);
    return cidr !== null && cidrContains(cidr, ip);
  });
}

/** Whether an address is one of these, or in a range among them. */
export const isAmong = (address: string, entries: readonly string[]) =>
  entries.some((entry) =>
    isAddressRange(entry)
      ? inRanges(address, [entry])
      : (normalizeIp(entry) ?? entry) === (normalizeIp(address) ?? address),
  );

/** Sorts addresses by number, IPv4 first, ranges by where they start; anything unreadable last. */
export function compareAddresses(a: string, b: string): number {
  const x = parseIp(a.split("/")[0] as string);
  const y = parseIp(b.split("/")[0] as string);
  if (!x || !y) return x ? -1 : y ? 1 : a.localeCompare(b);
  if (x.family !== y.family) return x.family - y.family;
  return x.value < y.value ? -1 : x.value > y.value ? 1 : 0;
}

export interface NetworkAddresses {
  ranges: readonly string[];
  /** Every address in the network, with whoever has it. */
  addresses: readonly { address: string; deviceId: string; delivered?: boolean | undefined }[];
}

export interface AddressWarning {
  address: string;
  deviceId: string;
  kind: "outside" | "duplicate";
}

/**
 * What to point out in one network: addresses outside its ranges (only judged against ranges of
 * the same family; link-local ones are always fine, and what only a source says isn't a mistake
 * someone made) and addresses used twice.
 */
export function addressWarnings({ ranges, addresses }: NetworkAddresses): AddressWarning[] {
  const cidrs = ranges.flatMap((range) => parseCidr(range) ?? []);
  const uses = new Map<string, number>();
  for (const { address } of addresses) {
    const key = normalizeInterfaceAddress(address) ?? address;
    uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  const linkLocal = parseCidr("fe80::/10") as Cidr;
  return addresses.flatMap(({ address, deviceId, delivered }) => {
    const range = isAddressRange(address) ? parseCidr(address) : null;
    const ip = range ?? parseIp(address);
    const warnings: AddressWarning[] = [];
    if (!ip) return warnings;
    const sameFamily = cidrs.filter((cidr) => cidr.family === ip.family);
    if (
      !delivered &&
      sameFamily.length > 0 &&
      !cidrContains(linkLocal, ip) &&
      !sameFamily.some((cidr) => cidrContains(cidr, ip) && (!range || range.prefix >= cidr.prefix))
    ) {
      warnings.push({ address, deviceId, kind: "outside" });
    }
    if ((uses.get(normalizeInterfaceAddress(address) ?? address) ?? 0) > 1) {
      warnings.push({ address, deviceId, kind: "duplicate" });
    }
    return warnings;
  });
}

/** Lower case with colons, from any of the usual spellings; null if it isn't a MAC address. */
export function normalizeMac(text: string): string | null {
  const trimmed = text.trim();
  if (!/^([0-9a-f]{2}([:-]?)){5}[0-9a-f]{2}$|^([0-9a-f]{4}\.){2}[0-9a-f]{4}$/i.test(trimmed)) {
    return null;
  }
  const hex = trimmed.replace(/[^0-9a-f]/gi, "").toLowerCase();
  return hex.match(/../g)?.join(":") ?? null;
}

/**
 * A locally administered address: what phones and laptops make up per network (and what
 * virtual machines get). It names no manufacturer and may change.
 */
export function isPrivateMac(mac: string): boolean {
  return (Number.parseInt(mac.slice(0, 2), 16) & 2) !== 0;
}

/**
 * Whether what somebody typed finds one of these addresses: a part of an address, a whole address
 * in any spelling, a range (`192.0.2.0/24`), or a MAC address or a part of it, also in any spelling.
 */
export function matchesAddress(
  query: string,
  addresses: readonly string[],
  macs: readonly string[] = [],
): boolean {
  const text = query.trim().toLowerCase();
  if (!text) return true;
  if ([...addresses, ...macs].some((entry) => entry.toLowerCase().includes(text))) return true;
  const range = parseCidr(text);
  if (range) {
    return addresses.some((entry) => {
      const ip = parseIp(entry.split("/")[0] as string);
      return ip !== null && cidrContains(range, ip);
    });
  }
  if (normalizeIp(text)) return isAmong(text, addresses);
  // "192.0" is the start of an IPv4 address, not of a MAC address.
  if (!/^[0-9a-f:.-]{4,}$/.test(text) || (/^[\d.]*$/.test(text) && !normalizeMac(text)))
    return false;
  const hex = text.replace(/[:.-]/g, "");
  return (
    hex.length >= 4 && macs.some((mac) => mac.replace(/[:.-]/g, "").toLowerCase().includes(hex))
  );
}
