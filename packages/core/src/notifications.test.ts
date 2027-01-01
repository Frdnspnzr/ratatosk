import { describe, expect, it } from "vitest";
import {
  applyRules,
  type ChannelRules,
  composeMessage,
  DEFAULT_RULES,
  formatDuration,
  isTimeZone,
  type NoticeDetails,
  type OpenProblem,
  type WatchedThing,
} from "./notifications.ts";
import type { Status } from "./status.ts";

const start = new Date("2026-03-01T12:00:00Z");
const at = (minutes: number) => new Date(start.getTime() + minutes * 60_000);

/** A channel watching one thing, whose status changes over time. */
function channel(rules: Partial<ChannelRules> = {}) {
  let open: OpenProblem[] = [];
  let thing: WatchedThing | undefined = { status: "ok", since: start };
  return {
    change(status: Status | null, minute: number) {
      thing = { status, since: at(minute) };
    },
    remove() {
      thing = undefined;
    },
    run(minute: number) {
      const things = new Map(thing ? [["t", thing]] : []);
      const result = applyRules({ ...DEFAULT_RULES, ...rules }, things, open, at(minute));
      open = result.open;
      return result.notices.map((n) => (n.type === "recovery" ? "ok" : n.status));
    },
    get open() {
      return open;
    },
  };
}

describe("applyRules", () => {
  it("waits until a thing has been down long enough", () => {
    const c = channel();
    c.change("down", 0);
    expect(c.run(4)).toEqual([]);
    expect(c.run(5)).toEqual(["down"]);
    expect(c.run(6)).toEqual([]);
  });

  it("reports at once with a delay of 0", () => {
    const c = channel({ down: 0 });
    c.change("down", 0);
    expect(c.run(0)).toEqual(["down"]);
  });

  it("reports only selected statuses, and never affected or paused", () => {
    const c = channel();
    for (const status of ["warning", "unknown", "affected", "paused"] as const) {
      c.change(status, 0);
      expect(c.run(60)).toEqual([]);
    }
  });

  it("starts counting again with every change of status", () => {
    const c = channel({ warning: 15 });
    c.change("warning", 0);
    expect(c.run(8)).toEqual([]);
    c.change("down", 8);
    expect(c.run(12)).toEqual([]);
    expect(c.run(13)).toEqual(["down"]);
  });

  it("doesn't repeat itself while a thing isn't OK again", () => {
    const c = channel();
    c.change("down", 0);
    expect(c.run(5)).toEqual(["down"]);
    c.change("unknown", 6);
    expect(c.run(30)).toEqual([]);
    c.change("down", 31);
    expect(c.run(60)).toEqual([]);
  });

  it("reports another selected status of the same problem", () => {
    const c = channel({ warning: 15 });
    c.change("warning", 0);
    expect(c.run(15)).toEqual(["warning"]);
    c.change("down", 20);
    expect(c.run(25)).toEqual(["down"]);
    c.change("warning", 30);
    expect(c.run(45)).toEqual(["warning"]);
    // From the first reported status, however often it changed.
    expect(c.open).toEqual([{ thingId: "t", status: "warning", since: at(0) }]);
  });

  it("reports a recovery at once, only for a real OK", () => {
    const c = channel();
    c.change("down", 0);
    c.run(5);
    c.change("warning", 10);
    expect(c.run(11)).toEqual([]);
    c.change("ok", 12);
    expect(c.run(12)).toEqual(["ok"]);
    expect(c.run(13)).toEqual([]);
  });

  it("only reports a recovery for what it has reported", () => {
    const c = channel();
    c.change("down", 0);
    expect(c.run(2)).toEqual([]);
    c.change("ok", 3);
    expect(c.run(3)).toEqual([]);
  });

  it("ends the problem silently without recovery messages", () => {
    const c = channel({ recovery: false });
    c.change("down", 0);
    c.run(5);
    c.change("ok", 6);
    expect(c.run(6)).toEqual([]);
    c.change("down", 7);
    expect(c.run(12)).toEqual(["down"]);
  });

  it("keeps the problem open while paused", () => {
    const c = channel();
    c.change("down", 0);
    c.run(5);
    c.change("paused", 6);
    expect(c.run(7)).toEqual([]);
    c.change("down", 8);
    expect(c.run(30)).toEqual([]);
    c.change("ok", 31);
    expect(c.run(31)).toEqual(["ok"]);
  });

  it("ends the problem without a message when the thing is gone or no longer monitored", () => {
    for (const end of ["remove", "unmonitor"] as const) {
      const c = channel();
      c.change("down", 0);
      c.run(5);
      if (end === "remove") c.remove();
      else c.change(null, 6);
      expect(c.run(7)).toEqual([]);
      expect(c.open).toEqual([]);
    }
  });

  it("reports problems that already exist, also when a status is selected later", () => {
    const things = new Map<string, WatchedThing>([["t", { status: "warning", since: at(-60) }]]);
    const first = applyRules(DEFAULT_RULES, things, [], start);
    expect(first.notices).toEqual([]);
    const selected = applyRules({ ...DEFAULT_RULES, warning: 15 }, things, first.open, start);
    expect(selected.notices).toMatchObject([{ status: "warning", since: at(-60) }]);
  });
});

const notice = (name: string, more: Partial<NoticeDetails> = {}): NoticeDetails =>
  ({
    type: "problem",
    thingId: name,
    status: "down",
    since: start,
    name,
    reason: "",
    affects: [],
    url: `https://app.example.com/${name}`,
    ...more,
  }) as NoticeDetails;

const options = { timeZone: "Europe/Vienna", dashboardUrl: "https://app.example.com/dashboard" };

describe("composeMessage", () => {
  it("says about one thing since when, why, what it affects and where to look", () => {
    const message = composeMessage(
      [notice("nas", { reason: "No answer to ping", affects: ["a", "b", "c", "d", "e"] })],
      options,
    );
    expect(message).toEqual({
      title: "Down: nas",
      body: "Since 1 Mar 2026, 13:00\nNo answer to ping\nAffects a, b, c and 2 more\nhttps://app.example.com/nas",
      priority: "high",
      url: "https://app.example.com/nas",
    });
  });

  it("says about a recovery from when to when and how long", () => {
    const message = composeMessage(
      [notice("nas", { type: "recovery", until: at(75) } as Partial<NoticeDetails>)],
      options,
    );
    expect(message.title).toBe("OK: nas");
    expect(message.priority).toBe("low");
    expect(message.body).toContain("From 1 Mar 2026, 13:00 to 1 Mar 2026, 14:15 (1 h 15 min)");
  });

  it("sums up several things, the worst first and with its priority", () => {
    const message = composeMessage(
      [notice("b", { status: "warning" } as Partial<NoticeDetails>), notice("a"), notice("c")],
      options,
    );
    expect(message.title).toBe("2 down, 1 warning");
    expect(message.priority).toBe("high");
    expect(message.url).toBe(options.dashboardUrl);
    expect(message.body.indexOf("Down: a")).toBeLessThan(message.body.indexOf("Warning: b"));
  });

  it("names at most 20 things", () => {
    const many = Array.from({ length: 32 }, (_, i) => notice(`host-${i}`));
    const { body, title } = composeMessage(many, options);
    expect(title).toBe("32 down");
    expect(body.match(/^Down: /gm)).toHaveLength(20);
    expect(body).toContain("and 12 more");
  });
});

it("formats durations and knows time zones", () => {
  expect(formatDuration(30_000)).toBe("less than a minute");
  expect(formatDuration(120 * 60_000)).toBe("2 h");
  expect(formatDuration((2 * 1440 + 185) * 60_000)).toBe("2 d 3 h");
  expect(isTimeZone("Europe/Vienna")).toBe(true);
  expect(isTimeZone("Nowhere/City")).toBe(false);
});
