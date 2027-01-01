import { describe, expect, it } from "vitest";
import {
  curve,
  DEFAULT_THRESHOLDS,
  isSourceStale,
  suggestMatch,
  thresholdState,
} from "./integrations.ts";

describe("suggestMatch", () => {
  const devices = [
    { id: "a", name: "nas", macs: ["00:00:5e:00:53:01"] },
    { id: "b", name: "web", macs: [] },
  ];

  it("prefers the MAC address over the name", () => {
    expect(suggestMatch({ name: "web", macs: ["00:00:5e:00:53:01"] }, devices)).toBe("a");
  });

  it("falls back to the name, without its domain", () => {
    expect(suggestMatch({ name: "WEB.example.com", macs: [] }, devices)).toBe("b");
  });

  it("suggests nothing for a name that two have", () => {
    const twice = [...devices, { id: "c", name: "web", macs: [] }];
    expect(suggestMatch({ name: "web", macs: [] }, twice)).toBeNull();
  });

  it("goes by addresses before the name, skipping what several have", () => {
    const addressed = [
      { id: "a", name: "nas", macs: [], addresses: ["100.64.0.5", "192.0.2.5", "172.17.0.1"] },
      { id: "b", name: "web", macs: [], addresses: ["192.0.2.6", "172.17.0.1"] },
    ];
    const match = (...addresses: string[][]) =>
      suggestMatch({ name: "web", macs: [], addresses }, addressed);
    expect(match(["100.64.0.5"], ["192.0.2.6"])).toBe("a");
    expect(match(["100.64.0.9"], ["192.0.2.5"])).toBe("a");
    expect(match([], ["172.17.0.1"])).toBe("b");
    expect(match([], ["192.0.2.5", "192.0.2.6"])).toBe("b");
  });
});

describe("thresholds", () => {
  it("warns a full disk at 80 % and calls it down at 95 %", () => {
    const disk = DEFAULT_THRESHOLDS.disk;
    expect([79, 80, 95].map((v) => thresholdState(v, disk))).toEqual(["ok", "warning", "down"]);
  });

  it("never judges the CPU by default", () => {
    expect(thresholdState(100, DEFAULT_THRESHOLDS.cpu)).toBe("ok");
  });
});

it("counts a source as stale after five minutes", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  expect(isSourceStale(null, now)).toBe(true);
  expect(isSourceStale(new Date("2026-01-01T11:56:00Z"), now)).toBe(false);
  expect(isSourceStale(new Date("2026-01-01T11:54:00Z"), now)).toBe(true);
});

describe("curve", () => {
  const now = new Date("2026-01-02T12:05:00Z");
  const at = (time: string, value: number, samples = 1) => ({
    at: new Date(time),
    min: value,
    avg: value,
    max: value,
    samples,
  });

  it("sums up what falls into a point and leaves gaps empty", () => {
    const points = curve(
      [at("2026-01-02T12:01:00Z", 10, 1), at("2026-01-02T12:02:00Z", 40, 2)],
      "day",
      now,
    );
    expect(points).toHaveLength(144);
    expect(points.at(-1)).toMatchObject({ min: 10, avg: 30, max: 40 });
    expect(points.at(-2)).toMatchObject({ min: null, avg: null, max: null });
  });

  it("drops what is older than the range", () => {
    const points = curve([at("2025-12-20T00:00:00Z", 5)], "week", now);
    expect(points.every((p) => p.avg === null)).toBe(true);
  });
});
