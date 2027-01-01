/**
 * The address map of a network (GLOSSARY.md): who has which address of a range, and how the range
 * is laid out. Ranges can be huge, so free addresses are kept as spans and never listed.
 */
import type { AddressMethod, DeviceRole } from "./inventory.ts";
import {
  type AddressSpan,
  type Cidr,
  cidrContains,
  cidrSize,
  formatIp,
  isAddressRange,
  parseIp,
} from "./net.ts";

/** What an address is shown as. The first one that fits wins, so every address has exactly one. */
export const MAP_ROLES = [
  "gateway",
  "router",
  "access_point",
  "switch",
  "storage",
  "server",
  "appliance",
  "client",
  "unknown",
] as const;
export type MapRole = (typeof MAP_ROLES)[number];

/**
 * The one role a device is shown by on the map. The gateway of the network counts as one even if
 * its device is only a router; `unknown` is a device without roles, or something undocumented.
 */
export function mapRoleOf(roles: readonly DeviceRole[], gateway: boolean): MapRole {
  if (gateway || roles.includes("internet_gateway")) return "gateway";
  return MAP_ROLES.find((role) => (roles as readonly string[]).includes(role)) ?? "unknown";
}

/** An address as a source or a scan knows it, whether or not somebody documented it. */
export interface SeenAddress {
  address: string;
  mac: string | null;
  /** What it calls itself; may be empty. */
  name: string;
  /** The source that says so; null: a scan found it. */
  source: string | null;
  /** From a DHCP server: whether the lease is a static one. */
  lease: "static" | "dynamic" | null;
  /** For what a scan found. */
  seenAt: string | null;
}

/** How an address came about; null: nobody says. */
export type Assignment = "static_lease" | "dynamic" | "static";

/** Somebody who has an address. */
export interface AddressUse {
  address: string;
  role: MapRole;
  /** Null: not documented. */
  deviceId: string | null;
  name: string;
  mac: string | null;
  assignment: Assignment | null;
  source: string | null;
  /** The source no longer has it. */
  gone: boolean;
  seenAt: string | null;
}

interface MapDevice {
  id: string;
  name: string;
  roles: readonly DeviceRole[];
  interfaces: readonly {
    networkId: string;
    mac: string | null;
    gateway: boolean;
    addresses: readonly {
      address: string;
      method: AddressMethod | null;
      source?: string | undefined;
      gone?: boolean | undefined;
    }[];
  }[];
}

const byLease = { static: "static_lease", dynamic: "dynamic" } as const;
const byMethod = { static: "static", dhcp: "dynamic" } as const;

/** Everyone who has an address in a network: documented devices first, then what was only seen. */
export function addressUses(
  networkId: string,
  devices: readonly MapDevice[],
  seen: readonly SeenAddress[],
): AddressUse[] {
  const leases = new Map(seen.flatMap((s) => (s.lease ? [[s.address, s] as const] : [])));
  // Whom a lease belongs to, where the documentation has no other MAC address.
  const explained = new Set<SeenAddress>();
  const uses: AddressUse[] = [];
  for (const device of devices) {
    for (const entry of device.interfaces) {
      if (entry.networkId !== networkId) continue;
      for (const { address, method, source, gone = false } of entry.addresses) {
        if (isAddressRange(address)) continue;
        const found = leases.get(address);
        const lease = found && (!entry.mac || found.mac === entry.mac) ? found : undefined;
        if (lease) explained.add(lease);
        uses.push({
          address,
          role: mapRoleOf(device.roles, entry.gateway),
          deviceId: device.id,
          name: device.name,
          mac: entry.mac,
          assignment: lease?.lease ? byLease[lease.lease] : method && byMethod[method],
          source: lease?.source ?? source ?? null,
          gone,
          seenAt: null,
        });
      }
    }
  }
  const taken = new Set(uses.flatMap((use) => (use.gone ? [] : use.address)));
  for (const entry of seen) {
    // A lease nobody explains is somebody else; anything else is most likely who has the address.
    if (explained.has(entry) || (!entry.lease && taken.has(entry.address))) continue;
    taken.add(entry.address);
    uses.push({
      address: entry.address,
      role: "unknown",
      deviceId: null,
      name: entry.name,
      mac: entry.mac,
      assignment: entry.lease && byLease[entry.lease],
      source: entry.source,
      gone: false,
      seenAt: entry.seenAt,
    });
  }
  return uses;
}

/** Up to here a map shows every address by default: eight times a `/24`. */
export const MAP_LIMIT = 2048n;
/** Up to here all addresses can be shown; an IPv6 `/64` can't. */
const DRAWABLE = 1n << 24n;
/** A complete map is shown in parts of at most this size, or it gets too long for a browser. */
const PART_PREFIX_BITS = 20;
/** Addresses per section of a complete map, and per step of a shortened one. */
const BLOCK = 256n;
const STEP = 16n;
/** Shorter stretches of free addresses between used ones aren't worth leaving out. */
const SHORTEST_GAP = 64n;

interface Span {
  start: bigint;
  end: bigint;
}

export interface AddressMap {
  cidr: Cidr;
  size: bigint;
  /** Who has an address, the one it is shown as first. */
  uses: ReadonlyMap<bigint, readonly AddressUse[]>;
  /** The used addresses, ascending. */
  used: readonly bigint[];
  /** The DHCP ranges as far as they are in this range, ascending and without overlaps. */
  dhcp: readonly Span[];
  /** The network and the broadcast address, unless someone uses them. */
  reserved: readonly bigint[];
  /** Small enough to show everything by default. */
  small: boolean;
  /** Whether all of it can be shown at all. */
  drawable: boolean;
}

const ascending = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const sizeOf = ({ start, end }: Span) => end - start + 1n;
export const isIn = (value: bigint, spans: readonly Span[]) =>
  spans.some(({ start, end }) => value >= start && value <= end);

/** Current before gone, documented before unknown, then by role. */
const precedence = (a: AddressUse, b: AddressUse) =>
  Number(a.gone) - Number(b.gone) ||
  Number(a.deviceId === null) - Number(b.deviceId === null) ||
  MAP_ROLES.indexOf(a.role) - MAP_ROLES.indexOf(b.role);

export function addressMap(
  cidr: Cidr,
  all: readonly AddressUse[],
  dhcpRanges: readonly AddressSpan[],
  /** The whole range, if `cidr` is only a part of it. */
  whole: Cidr = cidr,
): AddressMap {
  const size = cidrSize(cidr);
  const first = cidr.value;
  const last = first + size - 1n;
  const uses = new Map<bigint, AddressUse[]>();
  for (const use of all) {
    const ip = parseIp(use.address);
    if (!ip || !cidrContains(cidr, ip)) continue;
    const others = uses.get(ip.value);
    if (others) others.push(use);
    else uses.set(ip.value, [use]);
  }
  for (const list of uses.values()) list.sort(precedence);

  const dhcp: Span[] = [];
  const clipped = dhcpRanges
    .filter((span) => span.family === cidr.family && span.start <= last && span.end >= first)
    .map((span) => ({ start: max(span.start, first), end: min(span.end, last) }))
    .sort((a, b) => ascending(a.start, b.start));
  for (const span of clipped) {
    const before = dhcp.at(-1);
    if (before && span.start <= before.end + 1n) before.end = max(before.end, span.end);
    else dhcp.push(span);
  }
  const edges = [whole.value, whole.value + cidrSize(whole) - 1n];
  return {
    cidr,
    size,
    uses,
    used: [...uses.keys()].sort(ascending),
    dhcp,
    // A /31 or /32 has neither, and IPv6 knows no broadcast.
    reserved:
      cidr.family === 4 && whole.prefix < 31
        ? edges.filter((value) => value >= first && value <= last && !uses.has(value))
        : [],
    small: size <= MAP_LIMIT,
    drawable: size <= DRAWABLE,
  };
}

/** The spans left of `span` without these addresses (ascending). */
function without(span: Span, values: readonly bigint[]): Span[] {
  const left: Span[] = [];
  let { start } = span;
  for (const value of values) {
    if (value < start || value > span.end) continue;
    if (value > start) left.push({ start, end: value - 1n });
    start = value + 1n;
  }
  if (start <= span.end) left.push({ start, end: span.end });
  return left;
}

/** Free addresses, apart by whether the DHCP server may hand them out. */
export function freeSpans(map: AddressMap): { dhcp: Span[]; other: Span[] } {
  const first = map.cidr.value;
  const taken = [...map.used, ...map.reserved].sort(ascending);
  const outside: Span[] = [];
  let start = first;
  for (const span of map.dhcp) {
    if (span.start > start) outside.push({ start, end: span.start - 1n });
    start = span.end + 1n;
  }
  if (start < first + map.size) outside.push({ start, end: first + map.size - 1n });
  return {
    dhcp: map.dhcp.flatMap((span) => without(span, taken)),
    other: outside.flatMap((span) => without(span, taken)),
  };
}

export const countOf = (spans: readonly Span[]) =>
  spans.reduce((sum, span) => sum + sizeOf(span), 0n);

/** A part of a map with a heading of its own. */
export interface MapSection {
  key: string;
  /** `span`: consecutive addresses; the others bring together what is the same. */
  kind: "span" | "used" | MapRole | "reserved" | "free_dhcp" | "free";
  spans: Span[];
  size: bigint;
  /** How many of its addresses are used. */
  used: number;
  /** Left out of a shortened map: only its heading is shown. */
  collapsed: boolean;
}

const section = (
  kind: MapSection["kind"],
  spans: Span[],
  used: number,
  collapsed = false,
): MapSection => ({
  key: `${kind} ${spans[0]?.start}${collapsed ? " left out" : ""}`,
  kind,
  spans,
  size: countOf(spans),
  used,
  collapsed,
});

const single = (values: readonly bigint[]): Span[] =>
  values.map((value) => ({ start: value, end: value }));

/** Cuts a span where a new block begins. */
function blocks({ start, end }: Span): Span[] {
  const parts: Span[] = [];
  for (let at = start; at <= end; at = (at / BLOCK + 1n) * BLOCK) {
    parts.push({ start: at, end: min((at / BLOCK + 1n) * BLOCK - 1n, end) });
  }
  return parts;
}

/** What is worth showing of a big range: around used addresses and the ends of the DHCP ranges. */
function interesting(map: AddressMap): Span[] {
  const first = map.cidr.value;
  const last = first + map.size - 1n;
  const values = [...map.used, ...map.dhcp.flatMap(({ start, end }) => [start, end])];
  const spans: Span[] = [];
  for (const value of (values.length > 0 ? values : [first]).sort(ascending)) {
    const start = max((value / STEP) * STEP, first);
    const end = min(start + STEP - 1n, last);
    const before = spans.at(-1);
    if (before && start - before.end <= SHORTEST_GAP) before.end = max(before.end, end);
    else spans.push({ start, end });
  }
  return spans;
}

function byAddress(map: AddressMap, complete: boolean): MapSection[] {
  const first = map.cidr.value;
  const last = first + map.size - 1n;
  if (!complete && !map.drawable) {
    return map.used.length > 0 ? [section("used", single(map.used), map.used.length)] : [];
  }
  // The used addresses are ascending, and so are the sections: one pass over both.
  let next = 0;
  const show = (span: Span) => {
    const before = next;
    while (next < map.used.length && (map.used[next] as bigint) <= span.end) next++;
    return section("span", [span], next - before);
  };
  if (complete) return blocks({ start: first, end: last }).map(show);
  const sections: MapSection[] = [];
  const leaveOut = (start: bigint, end: bigint) => {
    if (start <= end) sections.push(section("span", [{ start, end }], 0, true));
  };
  let at = first;
  for (const span of interesting(map)) {
    leaveOut(at, span.start - 1n);
    sections.push(...blocks(span).map(show));
    at = span.end + 1n;
  }
  leaveOut(at, last);
  return sections;
}

function byRole(map: AddressMap, complete: boolean): MapSection[] {
  const values = new Map<MapRole, bigint[]>();
  for (const value of map.used) {
    const role = map.uses.get(value)?.[0]?.role ?? "unknown";
    const own = values.get(role);
    if (own) own.push(value);
    else values.set(role, [value]);
  }
  // Nearly all of a range nobody can draw is free; saying so helps nobody.
  const free = map.drawable ? freeSpans(map) : { dhcp: [], other: [] };
  return [
    ...MAP_ROLES.map((role) => {
      const own = values.get(role) ?? [];
      return section(role, single(own), own.length);
    }),
    section("reserved", single(map.reserved), 0),
    section("free_dhcp", free.dhcp, 0, !complete),
    section("free", free.other, 0, !complete),
  ].filter(({ spans }) => spans.length > 0);
}

/** The map in the wanted order; `complete`: with every address, as far as it can be drawn. */
export function mapSections(
  map: AddressMap,
  { order, complete }: { order: "address" | "role"; complete: boolean },
): MapSection[] {
  const whole = map.small || (complete && map.drawable);
  return order === "role" ? byRole(map, whole) : byAddress(map, whole);
}

/** Up to `count` addresses of a section, from the one at `from` on. */
export function sectionAddresses({ spans }: MapSection, from: number, count: number): bigint[] {
  const values: bigint[] = [];
  let skip = BigInt(from);
  for (const span of spans) {
    const size = sizeOf(span);
    if (skip >= size) {
      skip -= size;
      continue;
    }
    for (let at = span.start + skip; at <= span.end && values.length < count; at++) values.push(at);
    skip = 0n;
    if (values.length >= count) break;
  }
  return values;
}

/** The parts a complete map is shown in; most have only one, themselves. */
export function mapParts(cidr: Cidr): Cidr[] {
  const prefix = (cidr.family === 4 ? 32 : 128) - PART_PREFIX_BITS;
  if (cidr.prefix >= prefix || cidrSize(cidr) > DRAWABLE) return [cidr];
  const size = 1n << BigInt(PART_PREFIX_BITS);
  return Array.from({ length: Number(cidrSize(cidr) / size) }, (_, i) => ({
    ...cidr,
    prefix,
    value: cidr.value + BigInt(i) * size,
  }));
}

/**
 * The part of an address that differs within a range: ".10" of a `/24`, "3.10" of a `/16`. In a
 * range nobody can show completely it is the whole address.
 */
export function shortAddress({ family, prefix }: Cidr, value: bigint): string {
  const address = formatIp({ family, value });
  if (family === 6) return 128 - prefix > 16 ? address : (value & 0xffffn).toString(16);
  return address
    .split(".")
    .slice(Math.min(3, Math.floor(prefix / 8)))
    .join(".");
}
