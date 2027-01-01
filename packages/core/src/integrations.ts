/** Integrations (GLOSSARY.md, ADR 0103): what a source delivers and what follows from it. */
import type { CheckState } from "./checks.ts";

export const SOURCE_KINDS = ["proxmox", "adguard", "hetzner", "healthchecks", "tailscale"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SOURCE_OBJECT_KINDS = [
  "cluster",
  "node",
  "vm",
  "container",
  "lease",
  "server",
  "volume",
  "storage_box",
  "healthcheck",
  "tailscale_device",
] as const;
export type SourceObjectKind = (typeof SOURCE_OBJECT_KINDS)[number];

/** CPU, memory and disk are percentages, the network metrics bytes per second. */
export const METRICS = ["cpu", "memory", "disk", "network_in", "network_out"] as const;
export type Metric = (typeof METRICS)[number];

/** Sources are read this often. */
export const SOURCE_INTERVAL_SECONDS = 60;
/** Without a successful read for this long, what a source says is Unknown. */
export const SOURCE_STALE_SECONDS = 300;

export const isSourceStale = (lastSuccessAt: Date | null, now: Date) =>
  !lastSuccessAt || now.getTime() - lastSuccessAt.getTime() > SOURCE_STALE_SECONDS * 1000;

/** What a source says about whether a thing runs; `late`: overdue, but not yet given up on. */
export type ObjectState = "up" | "late" | "down" | "unknown";

export interface SourceNic {
  name: string;
  mac: string | null;
  /** IP addresses and IPv6 ranges. */
  addresses: string[];
  /** Not every address could be asked this time; the ones known before stay. */
  incomplete?: boolean;
  /** The network it is in, a provider's unless it says so, to create it if none covers the card. */
  network?: { name: string; range: string; kind?: "vpn"; furtherRanges?: string[] };
  /** The addresses are public ones, in the built-in network "Internet". */
  internet?: boolean;
}

/** What is known about an object besides its name and state. */
export interface SourceObjectData {
  /** Guests: the name of the node they are on. */
  node?: string;
  nics?: SourceNic[];
  /** Percent, 0 to 100; network metrics in bytes per second. */
  metrics?: Partial<Record<Metric, number>>;
  /** Why a metric this kind of object has isn't delivered. */
  unavailable?: Partial<Record<Metric, string>>;
  /** Volumes and storage boxes. */
  capacityBytes?: number;
  usedBytes?: number;
  /** Volumes: the `externalId` of the server it is attached to; null: to none. */
  server?: string | null;
  /** Tailscale: the addresses it is reached at outside the tailnet, to recognize it by. */
  endpoints?: string[];
  /** Leases only. */
  lease?: { mac: string; address: string; hostname: string; static: boolean };
}

export interface ReadObject {
  /** Stable within the source. */
  externalId: string;
  kind: SourceObjectKind;
  name: string;
  state: ObjectState | null;
  data: SourceObjectData;
  /** Details couldn't be asked this time; what was known before stays. */
  partial?: boolean;
}

export interface Thresholds {
  warnAt: number | null;
  downAt: number | null;
}

export const DEFAULT_THRESHOLDS: Record<Metric, Thresholds> = {
  cpu: { warnAt: null, downAt: null },
  memory: { warnAt: 90, downAt: null },
  disk: { warnAt: 80, downAt: 95 },
  network_in: { warnAt: null, downAt: null },
  network_out: { warnAt: null, downAt: null },
};

export function thresholdState(value: number, { warnAt, downAt }: Thresholds): CheckState {
  if (downAt !== null && value >= downAt) return "down";
  if (warnAt !== null && value >= warnAt) return "warning";
  return "ok";
}

export interface Matchable {
  id: string;
  name: string;
  macs: readonly string[];
  /** What it can be recognized by where there is no MAC address. */
  addresses?: readonly string[];
}

const shortName = (name: string) => name.trim().toLowerCase().split(".")[0] ?? "";

/**
 * What an object most likely is already: by MAC address first, then by each list of addresses in
 * turn, then by name. What several have in common says nothing.
 */
export function suggestMatch(
  object: {
    name: string;
    macs: readonly string[];
    addresses?: readonly (readonly string[])[];
  },
  candidates: readonly Matchable[],
): string | null {
  const byMac = candidates.find((c) => c.macs.some((mac) => object.macs.includes(mac)));
  if (byMac) return byMac.id;
  for (const addresses of object.addresses ?? []) {
    const having = candidates.filter((c) => c.addresses?.some((a) => addresses.includes(a)));
    if (having.length === 1) return having[0]?.id ?? null;
  }
  const name = shortName(object.name);
  if (!name) return null;
  const byName = candidates.filter((c) => shortName(c.name) === name);
  return byName.length === 1 ? (byName[0]?.id ?? null) : null;
}

export const macsOf = (data: SourceObjectData): string[] => [
  ...(data.nics ?? []).flatMap((nic) => nic.mac ?? []),
  ...(data.lease ? [data.lease.mac] : []),
];

export const HISTORY_RANGES = ["day", "week", "year"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

/** How far back a curve goes and how wide one of its points is, in seconds. */
export const HISTORY: Record<HistoryRange, { span: number; step: number }> = {
  day: { span: 86_400, step: 600 },
  week: { span: 7 * 86_400, step: 3600 },
  year: { span: 365 * 86_400, step: 86_400 },
};

export const RAW_RETENTION_DAYS = 7;
export const HOURLY_RETENTION_DAYS = 366;

export interface Measurement {
  at: Date;
  min: number;
  avg: number;
  max: number;
  samples: number;
}

export interface CurvePoint {
  at: number;
  /** Null: nothing was measured, the curve has a gap. */
  min: number | null;
  avg: number | null;
  max: number | null;
}

/** Evenly spaced points up to `now`, each summing up what was measured in it. */
export function curve(
  measurements: readonly Measurement[],
  range: HistoryRange,
  now: Date,
): CurvePoint[] {
  const { span, step } = HISTORY[range];
  const stepMs = step * 1000;
  const end = Math.floor(now.getTime() / stepMs) * stepMs;
  const count = Math.round(span / step);
  const start = end - (count - 1) * stepMs;
  const buckets = new Map<number, Measurement[]>();
  for (const m of measurements) {
    const at = Math.floor(m.at.getTime() / stepMs) * stepMs;
    if (at < start || at > end) continue;
    const bucket = buckets.get(at);
    if (bucket) bucket.push(m);
    else buckets.set(at, [m]);
  }
  return Array.from({ length: count }, (_, i) => {
    const at = start + i * stepMs;
    const bucket = buckets.get(at);
    if (!bucket) return { at, min: null, avg: null, max: null };
    const samples = bucket.reduce((n, m) => n + m.samples, 0);
    return {
      at,
      min: Math.min(...bucket.map((m) => m.min)),
      avg: bucket.reduce((sum, m) => sum + m.avg * m.samples, 0) / samples,
      max: Math.max(...bucket.map((m) => m.max)),
    };
  });
}
