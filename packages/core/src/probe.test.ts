import { expect, it } from "vitest";
import { isProbeConnected, PROBE_REPORT_SECONDS, PROBE_TIMEOUT_SECONDS } from "./probe.ts";

it("keeps a probe connected while up to two reports are missing", () => {
  const seen = new Date("2026-01-01T00:00:00Z");
  const after = (seconds: number) => new Date(seen.getTime() + seconds * 1000);
  expect(isProbeConnected(seen, seen)).toBe(true);
  expect(isProbeConnected(seen, after(PROBE_REPORT_SECONDS * 2 + 5))).toBe(true);
  expect(isProbeConnected(seen, after(PROBE_TIMEOUT_SECONDS + 1))).toBe(false);
});
