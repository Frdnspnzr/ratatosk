/** The history of metrics (RTK-15): raw values for a week, hours for a year. */
import {
  HISTORY,
  type HistoryRange,
  HOURLY_RETENTION_DAYS,
  type Measurement,
  type Metric,
  RAW_RETENTION_DAYS,
} from "@ratatosk/core";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { metricHours, metricSamples } from "../db/schema.ts";
import type { Tx } from "../workspaces/create.ts";

const HOUR = 3_600_000;

export interface Sample {
  workspaceId: string;
  deviceId: string;
  metric: Metric;
  at: Date;
  value: number;
}

/** Stores values and sums them into their hour right away, so there is nothing to catch up on. */
export async function recordSamples(tx: Tx, samples: readonly Sample[]) {
  for (const sample of samples) {
    const stored = await tx
      .insert(metricSamples)
      .values(sample)
      .onConflictDoNothing()
      .returning({ at: metricSamples.at });
    if (stored.length === 0) continue;
    const { value, ...key } = sample;
    await tx
      .insert(metricHours)
      .values({
        ...key,
        at: new Date(Math.floor(sample.at.getTime() / HOUR) * HOUR),
        min: value,
        avg: value,
        max: value,
        samples: 1,
      })
      .onConflictDoUpdate({
        target: [metricHours.deviceId, metricHours.metric, metricHours.at],
        set: {
          min: sql`least(${metricHours.min}, ${value}::real)`,
          max: sql`greatest(${metricHours.max}, ${value}::real)`,
          avg: sql`(${metricHours.avg} * ${metricHours.samples} + ${value}::real) / (${metricHours.samples} + 1)`,
          samples: sql`${metricHours.samples} + 1`,
        },
      });
  }
}

export async function pruneMetrics(db: Database, now: Date) {
  const before = (days: number) => new Date(now.getTime() - days * 86_400_000);
  await db.delete(metricSamples).where(lt(metricSamples.at, before(RAW_RETENTION_DAYS)));
  await db.delete(metricHours).where(lt(metricHours.at, before(HOURLY_RETENTION_DAYS)));
}

/** A day's curve comes from the raw values, a longer one from the hours. */
export async function measurements(
  db: Database,
  deviceId: string,
  metric: Metric,
  range: HistoryRange,
  now: Date,
): Promise<Measurement[]> {
  const since = new Date(now.getTime() - HISTORY[range].span * 1000);
  if (range === "day") {
    const rows = await db
      .select({ at: metricSamples.at, value: metricSamples.value })
      .from(metricSamples)
      .where(
        and(
          eq(metricSamples.deviceId, deviceId),
          eq(metricSamples.metric, metric),
          gte(metricSamples.at, since),
        ),
      );
    return rows.map(({ at, value }) => ({ at, min: value, avg: value, max: value, samples: 1 }));
  }
  return db
    .select({
      at: metricHours.at,
      min: metricHours.min,
      avg: metricHours.avg,
      max: metricHours.max,
      samples: metricHours.samples,
    })
    .from(metricHours)
    .where(
      and(
        eq(metricHours.deviceId, deviceId),
        eq(metricHours.metric, metric),
        gte(metricHours.at, since),
      ),
    );
}
