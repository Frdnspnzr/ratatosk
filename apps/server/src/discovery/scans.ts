/**
 * Scans and what they find (ADR 0107): the app asks, the probe collects the job with its next
 * report and sends the result back.
 */
import {
  type FoundHost,
  isPrivateMac,
  isProbeConnected,
  normalizeIp,
  normalizeMac,
  SCAN_TIMEOUT_SECONDS,
  type ScanJob,
  scanRanges,
} from "@ratatosk/core";
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import { discoveredHosts, probes, scans } from "../db/schema.ts";
import { conflict, notFound } from "../lib/domain.ts";
import type { Tx } from "../workspaces/create.ts";

const open = inArray(scans.status, ["pending", "running"]);

/** Gives up on scans nobody answered. */
export async function expireScans(tx: Tx, workspaceId: string, now: Date) {
  await tx
    .update(scans)
    .set({ status: "failed", error: "The probe didn't answer.", finishedAt: now })
    .where(
      and(
        eq(scans.workspaceId, workspaceId),
        open,
        lt(scans.createdAt, new Date(now.getTime() - SCAN_TIMEOUT_SECONDS * 1000)),
      ),
    );
}

/** "Scan now": one scan per connected probe that can. */
export async function requestScans(tx: Tx, workspaceId: string, now: Date) {
  await expireScans(tx, workspaceId, now);
  const rows = await tx.select().from(probes).where(eq(probes.workspaceId, workspaceId));
  const able = rows.filter((probe) => probe.canScan && isProbeConnected(probe.lastSeenAt, now));
  if (able.length === 0) {
    throw conflict(
      "no_probe",
      "No probe that can scan is connected. Settings shows the probes and their versions.",
    );
  }
  const running = await tx
    .select({ probeId: scans.probeId })
    .from(scans)
    .where(and(eq(scans.workspaceId, workspaceId), open));
  const busy = new Set(running.map((scan) => scan.probeId));
  const jobs = able.flatMap((probe) => {
    const ranges = scanRanges(probe.interfaces);
    return ranges.length > 0 && !busy.has(probe.id) ? [{ probeId: probe.id, ranges }] : [];
  });
  if (jobs.length === 0 && busy.size === 0) {
    throw conflict("nothing_to_scan", "The probe is in no network it could scan.");
  }
  if (jobs.length > 0) {
    await tx.insert(scans).values(jobs.map((job) => ({ ...job, workspaceId, createdAt: now })));
  }
}

/** The scan a probe should start now, if any; it counts as running from here on. */
export async function takeScanJob(tx: Tx, probeId: string): Promise<ScanJob | undefined> {
  const [job] = await tx
    .select({ id: scans.id, ranges: scans.ranges })
    .from(scans)
    .where(and(eq(scans.probeId, probeId), eq(scans.status, "pending")))
    .orderBy(asc(scans.createdAt))
    .limit(1);
  if (job) await tx.update(scans).set({ status: "running" }).where(eq(scans.id, job.id));
  return job;
}

interface Host {
  mac: string;
  addresses: string[];
  hostname: string;
}

/** Strangers choose their hostnames: no control characters, no endless ones. */
const cleanHostname = (name: string | null) =>
  (name ?? "")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .trim()
    .replace(/\.$/, "")
    .slice(0, 253);

/** One entry per MAC address, with all its addresses. */
function byMac(found: readonly FoundHost[]): Host[] {
  const hosts = new Map<string, Host>();
  for (const entry of found) {
    const mac = normalizeMac(entry.mac);
    const ip = normalizeIp(entry.ip);
    if (!mac || !ip) continue;
    const host = hosts.get(mac) ?? { mac, addresses: [], hostname: "" };
    if (!host.addresses.includes(ip)) host.addresses.push(ip);
    host.hostname ||= cleanHostname(entry.hostname);
    hosts.set(mac, host);
  }
  return [...hosts.values()];
}

/**
 * The earlier entry a randomized MAC address belongs to: one with the same hostname, or, where a
 * name is missing, the same address. So a phone with a new address is not a new thing, and what
 * was ignored or assigned stays that way.
 */
function previousOf<T extends Host>(host: Host, earlier: readonly T[]): T | undefined {
  const name = host.hostname.toLowerCase();
  return (
    earlier.find((other) => name !== "" && other.hostname.toLowerCase() === name) ??
    earlier.find(
      (other) =>
        (name === "" || other.hostname === "") &&
        other.addresses.some((address) => host.addresses.includes(address)),
    )
  );
}

export async function recordScan(
  tx: Tx,
  {
    workspaceId,
    scanId,
    probeName,
    hosts,
    error,
    now,
  }: {
    workspaceId: string;
    scanId: string;
    probeName: string;
    hosts: readonly FoundHost[];
    error?: string | undefined;
    now: Date;
  },
) {
  const [scan] = await tx
    .select({ id: scans.id })
    .from(scans)
    .innerJoin(probes, eq(probes.id, scans.probeId))
    .where(
      and(
        eq(scans.id, scanId),
        eq(scans.workspaceId, workspaceId),
        eq(probes.name, probeName),
        open,
      ),
    );
  if (!scan) throw notFound("Scan");
  if (error) {
    await tx
      .update(scans)
      .set({ status: "failed", error, finishedAt: now })
      .where(eq(scans.id, scanId));
    return;
  }

  const found = byMac(hosts);
  const macs = new Set(found.map((host) => host.mac));
  const known = await tx
    .select()
    .from(discoveredHosts)
    .where(eq(discoveredHosts.workspaceId, workspaceId))
    .orderBy(desc(discoveredHosts.lastSeenAt));
  const byAddress = new Map(known.map((row) => [row.mac, row]));
  // Entries with a randomized address that didn't show up this time may be back under a new one.
  const free = known.filter((row) => isPrivateMac(row.mac) && !macs.has(row.mac));

  for (const host of found) {
    let row = byAddress.get(host.mac);
    if (!row && isPrivateMac(host.mac)) {
      row = previousOf(host, free);
      if (row) free.splice(free.indexOf(row), 1);
    }
    const seen = { ...host, scanId, lastSeenAt: now };
    if (row) {
      await tx
        .update(discoveredHosts)
        .set({ ...seen, hostname: host.hostname || row.hostname })
        .where(eq(discoveredHosts.id, row.id));
    } else {
      await tx.insert(discoveredHosts).values({ ...seen, workspaceId, firstSeenAt: now });
    }
  }
  await tx.update(scans).set({ status: "done", finishedAt: now }).where(eq(scans.id, scanId));
}
