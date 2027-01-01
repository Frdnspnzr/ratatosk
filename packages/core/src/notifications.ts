/** What is worth a notification and what it says (ADR 0116, docs/domain/notifications.md). */
import type { Status } from "./status.ts";

export const CHANNEL_KINDS = ["ntfy"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/** What a channel can report as a problem. Affected and Paused never are. */
export const PROBLEM_STATUSES = ["down", "warning", "unknown"] as const;
export type ProblemStatus = (typeof PROBLEM_STATUSES)[number];

export interface ChannelRules {
  /** Minutes a thing has to be in this status (0: at once); null: not reported. */
  down: number | null;
  warning: number | null;
  unknown: number | null;
  /** Whether "OK again" is sent for a reported problem. */
  recovery: boolean;
}

export const DEFAULT_DELAYS: Record<ProblemStatus, number> = {
  down: 5,
  warning: 15,
  unknown: 15,
};
export const DEFAULT_RULES: ChannelRules = {
  down: DEFAULT_DELAYS.down,
  warning: null,
  unknown: null,
  recovery: true,
};
export const MAX_DELAY_MINUTES = 7 * 24 * 60;

/** A message that couldn't be sent is given up after this long. */
export const NOTIFICATION_KEEP_HOURS = 24;

/** A thing as the app shows it now, and since when it has had that status. */
export interface WatchedThing {
  status: Status | null;
  since: Date;
}

/** A problem a channel has reported and that hasn't ended. */
export interface OpenProblem {
  thingId: string;
  /** The last status reported. */
  status: ProblemStatus;
  /** When the first reported status began. */
  since: Date;
}

export type Notice =
  | { type: "problem"; thingId: string; status: ProblemStatus; since: Date }
  | { type: "recovery"; thingId: string; since: Date; until: Date };

const MINUTE = 60_000;

const isProblem = (status: Status): status is ProblemStatus =>
  (PROBLEM_STATUSES as readonly Status[]).includes(status);

/**
 * What one channel has to report now, and the problems that are open afterwards. `things` holds
 * everything that exists; a problem of a thing that is gone or no longer monitored just ends.
 */
export function applyRules(
  rules: ChannelRules,
  things: ReadonlyMap<string, WatchedThing>,
  open: readonly OpenProblem[],
  now: Date,
): { notices: Notice[]; open: OpenProblem[] } {
  const notices: Notice[] = [];
  const problems = new Map(open.map((problem) => [problem.thingId, problem]));
  for (const { thingId, since } of open) {
    const thing = things.get(thingId);
    if (thing && thing.status !== null && thing.status !== "ok") continue;
    problems.delete(thingId);
    if (thing?.status === "ok" && rules.recovery) {
      notices.push({ type: "recovery", thingId, since, until: thing.since });
    }
  }
  for (const [thingId, { status, since }] of things) {
    if (status === null || !isProblem(status)) continue;
    const delay = rules[status];
    if (delay === null || now.getTime() - since.getTime() < delay * MINUTE) continue;
    const before = problems.get(thingId);
    if (before?.status === status) continue;
    problems.set(thingId, { thingId, status, since: before?.since ?? since });
    notices.push({ type: "problem", thingId, status, since });
  }
  return { notices, open: [...problems.values()] };
}

// --- Messages --------------------------------------------------------------------------------

export type Priority = "high" | "default" | "low";

/** A finished message: all a kind of channel gets to see. */
export interface Message {
  title: string;
  body: string;
  priority: Priority;
  /** The thing, or the dashboard. */
  url: string;
}

/** A notice together with what the message says about its thing. */
export type NoticeDetails = Notice & {
  name: string;
  /** Why it has this status; empty if nothing says so. */
  reason: string;
  /** Names of what is affected by it. */
  affects: readonly string[];
  url: string;
};

const LABELS = { down: "Down", warning: "Warning", unknown: "Unknown", ok: "OK" } as const;
const PRIORITIES = { down: "high", warning: "default", unknown: "default", ok: "low" } as const;
const ORDER = ["down", "warning", "unknown", "ok"] as const;
const MAX_ENTRIES = 20;

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value });
    return value !== "";
  } catch {
    return false;
  }
}

/** "2 d 3 h", "1 h 5 min", "less than a minute". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 1) return "less than a minute";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const parts =
    days > 0
      ? [
          [days, "d"],
          [hours, "h"],
        ]
      : [
          [hours, "h"],
          [minutes % 60, "min"],
        ];
  return parts
    .filter(([n]) => n !== 0)
    .map(([n, unit]) => `${n} ${unit}`)
    .join(" ");
}

const statusOf = (notice: Notice) => (notice.type === "recovery" ? "ok" : notice.status);

function someNames(names: readonly string[]): string {
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
}

/** Everything due for a channel in one run is one message; `notices` must not be empty. */
export function composeMessage(
  notices: readonly NoticeDetails[],
  { timeZone, dashboardUrl }: { timeZone: string; dashboardUrl: string },
): Message {
  const format = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  });
  const when = (notice: NoticeDetails) =>
    notice.type === "recovery"
      ? `From ${format.format(notice.since)} to ${format.format(notice.until)} (${formatDuration(notice.until.getTime() - notice.since.getTime())})`
      : `Since ${format.format(notice.since)}`;
  const details = (notice: NoticeDetails) =>
    notice.type === "recovery"
      ? [when(notice)]
      : [
          when(notice),
          notice.reason,
          notice.affects.length > 0 ? `Affects ${someNames(notice.affects)}` : "",
        ].filter(Boolean);

  const sorted = [...notices].sort(
    (a, b) =>
      ORDER.indexOf(statusOf(a)) - ORDER.indexOf(statusOf(b)) || a.name.localeCompare(b.name),
  );
  const [first] = sorted;
  if (!first) throw new Error("a message needs something to say");
  // The worst comes first, and with it the highest priority.
  const priority = PRIORITIES[statusOf(first)];

  if (sorted.length === 1) {
    return {
      title: `${LABELS[statusOf(first)]}: ${first.name}`,
      body: [...details(first), first.url].join("\n"),
      priority,
      url: first.url,
    };
  }
  const title = ORDER.flatMap((status) => {
    const n = sorted.filter((notice) => statusOf(notice) === status).length;
    return n > 0 ? `${n} ${status === "ok" ? "OK" : status}` : [];
  }).join(", ");
  const entries = sorted
    .slice(0, MAX_ENTRIES)
    .map((notice) =>
      [`${LABELS[statusOf(notice)]}: ${notice.name}`, ...details(notice)].join("\n"),
    );
  if (sorted.length > MAX_ENTRIES) entries.push(`and ${sorted.length - MAX_ENTRIES} more`);
  return {
    title,
    body: [...entries, dashboardUrl].join("\n\n"),
    priority,
    url: dashboardUrl,
  };
}
