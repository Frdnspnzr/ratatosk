import { describe, expect, it } from "vitest";
import { type DomainLookup, judgeDomain } from "./domains.ts";

const now = new Date("2026-03-01T12:00:00Z");
const looked = (addresses: string[], cnames: string[] = []): DomainLookup => ({
  found: { addresses, cnames },
  error: "",
  lookedUpAt: now,
});
const target = { addresses: ["192.0.2.10", "2001:db8::10"] };

describe("judgeDomain", () => {
  it("accepts addresses of the target; a missing AAAA record is fine", () => {
    expect(judgeDomain(target, looked(["192.0.2.10"]), now).state).toBe("ok");
    expect(judgeDomain(target, looked(["192.0.2.10", "2001:0db8::0010"]), now).state).toBe("ok");
  });

  it("is down when any address belongs to something else", () => {
    const found = looked(["192.0.2.10", "2001:db8::99"]);
    expect(judgeDomain({ ...target, device: "web" }, found, now)).toEqual({
      state: "down",
      message: "Points at 2001:db8::99, which is not a known address of web",
    });
    expect(judgeDomain(target, found, now)).toEqual({
      state: "down",
      message: "Points at 2001:db8::99 instead of 192.0.2.10 or 2001:db8::10",
    });
    expect(judgeDomain(target, looked([]), now).state).toBe("down");
  });

  it("accepts any address in an IPv6 range of the target", () => {
    const ranged = { addresses: ["192.0.2.10", "2001:db8:1::/64"] };
    expect(judgeDomain(ranged, looked(["192.0.2.10", "2001:db8:1::1"]), now).state).toBe("ok");
    expect(judgeDomain(ranged, looked(["2001:db8:2::1"]), now).state).toBe("down");
  });

  it("follows the chain of CNAMEs", () => {
    const expected = { cname: "home.example.org" };
    const chain = looked(["192.0.2.1"], ["a.example.org", "home.example.org"]);
    expect(judgeDomain(expected, chain, now).state).toBe("ok");
    expect(judgeDomain(expected, looked(["192.0.2.1"]), now).state).toBe("down");
  });

  it("says what is unknown", () => {
    const stale = { ...looked(["192.0.2.10"]), lookedUpAt: new Date(now.getTime() - 16 * 60_000) };
    expect(judgeDomain(target, stale, now).state).toBe("unknown");
    expect(judgeDomain(target, { ...looked([]), error: "timeout" }, now).state).toBe("unknown");
    expect(judgeDomain(target, { found: null, error: "", lookedUpAt: null }, now).state).toBe(
      "unknown",
    );
    expect(judgeDomain({ missing: "No address." }, looked([]), now)).toEqual({
      state: "unknown",
      message: "No address.",
    });
  });
});
