import { describe, expect, it } from "vitest";
import { usageState } from "./storage.ts";

const limits = { capacityBytes: 1000, warnAtPercent: 80, warnAtBytes: null };

describe("usageState", () => {
  it("warns from the share of the capacity and never says down", () => {
    expect(usageState(799, limits)).toBe("ok");
    expect(usageState(800, limits)).toBe("warning");
    expect(usageState(1000, limits)).toBe("warning");
  });

  it("uses the limit set by hand when there is no capacity", () => {
    const bucket = { capacityBytes: null, warnAtPercent: 80, warnAtBytes: 500 };
    expect(usageState(499, bucket)).toBe("ok");
    expect(usageState(500, bucket)).toBe("warning");
  });

  it("says nothing without a usage or a limit", () => {
    expect(usageState(null, limits)).toBeNull();
    expect(usageState(900, { ...limits, warnAtPercent: null })).toBeNull();
    expect(usageState(900, { ...limits, capacityBytes: null })).toBeNull();
  });
});
