/** Storage (GLOSSARY.md): what holds data, and when it counts as full. */
import type { CheckState } from "./checks.ts";

export const STORAGE_KINDS = ["disk", "share", "volume", "storage_box", "bucket", "other"] as const;
export type StorageKind = (typeof STORAGE_KINDS)[number];

/** With a capacity, a storage warns from this share of it unless the user says otherwise. */
export const DEFAULT_STORAGE_WARN_PERCENT = 80;

export interface StorageLimits {
  capacityBytes: number | null;
  /** Percent of the capacity; null: never. */
  warnAtPercent: number | null;
  /** For a storage without a capacity; null: never. */
  warnAtBytes: number | null;
}

export const usedPercent = (usedBytes: number, capacityBytes: number) =>
  Math.min(100, (usedBytes / capacityBytes) * 100);

/**
 * Never `down`: a full storage warns for itself only, the services using it still run (ADR 0111).
 * Null without a usage or a limit to hold it against.
 */
export function usageState(usedBytes: number | null, limits: StorageLimits): CheckState | null {
  if (usedBytes === null) return null;
  const { capacityBytes, warnAtPercent, warnAtBytes } = limits;
  if (capacityBytes) {
    if (warnAtPercent === null) return null;
    return usedPercent(usedBytes, capacityBytes) >= warnAtPercent ? "warning" : "ok";
  }
  if (warnAtBytes === null) return null;
  return usedBytes >= warnAtBytes ? "warning" : "ok";
}
