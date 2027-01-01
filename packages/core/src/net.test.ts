import { describe, expect, it } from "vitest";
import {
  addressWarnings,
  compareAddresses,
  formatAddressSpan,
  inRanges,
  isPrivateMac,
  matchesAddress,
  normalizeInterfaceAddress,
  normalizeIp,
  normalizeMac,
  parseAddressSpan,
  parseCidr,
  spanInRanges,
} from "./net.ts";

describe("addresses", () => {
  it("writes them in their canonical form", () => {
    expect(normalizeIp(" 192.0.2.10 ")).toBe("192.0.2.10");
    expect(normalizeIp("2001:0DB8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8::1");
    expect(normalizeIp("::")).toBe("::");
    expect(normalizeIp("::ffff:192.0.2.1")).toBe("::ffff:c000:201");
  });

  it("refuses what is none", () => {
    for (const text of ["", "192.0.2", "192.0.2.256", "192.0.02.1", "1::2::3", "2001:db8:1", "x"]) {
      expect(normalizeIp(text), text).toBeNull();
    }
    expect(parseCidr("192.0.2.0")).toBeNull();
    expect(parseCidr("192.0.2.0/33")).toBeNull();
  });

  it("takes an IPv6 range for an interface, and an address with its network's size as one", () => {
    expect(normalizeInterfaceAddress("192.0.2.10")).toBe("192.0.2.10");
    expect(normalizeInterfaceAddress("2001:DB8:1:0::/64")).toBe("2001:db8:1::/64");
    expect(normalizeInterfaceAddress("2001:db8:1::1/64")).toBe("2001:db8:1::1");
    expect(normalizeInterfaceAddress("2001:db8:1::1/128")).toBe("2001:db8:1::1");
    for (const text of ["192.0.2.0/24", "2001:db8::/129", "2001:db8::/", "x/64"]) {
      expect(normalizeInterfaceAddress(text), text).toBeNull();
    }
  });

  it("knows what a range contains", () => {
    expect(inRanges("192.0.2.10", ["192.0.2.0/24"])).toBe(true);
    expect(inRanges("198.51.100.10", ["192.0.2.0/24", "2001:db8::/32"])).toBe(false);
    expect(inRanges("2001:db8::10", ["2001:db8::/64"])).toBe(true);
  });

  it("sorts by number, IPv4 first", () => {
    expect(["2001:db8::1", "192.0.2.10", "192.0.2.9"].sort(compareAddresses)).toEqual([
      "192.0.2.9",
      "192.0.2.10",
      "2001:db8::1",
    ]);
  });

  it("points out addresses outside the ranges and used twice", () => {
    const warnings = addressWarnings({
      ranges: ["192.0.2.0/24"],
      addresses: [
        { address: "192.0.2.10", deviceId: "a" },
        { address: "192.0.2.10", deviceId: "b" },
        { address: "198.51.100.1", deviceId: "c" },
        // No IPv6 range is documented, so this can't be judged.
        { address: "2001:db8::1", deviceId: "c" },
      ],
    });
    expect(warnings).toEqual([
      { address: "192.0.2.10", deviceId: "a", kind: "duplicate" },
      { address: "192.0.2.10", deviceId: "b", kind: "duplicate" },
      { address: "198.51.100.1", deviceId: "c", kind: "outside" },
    ]);
  });
});

describe("IPv6 ranges on interfaces", () => {
  const warnings = (address: string, delivered?: boolean) =>
    addressWarnings({
      ranges: ["2001:db8:1::/64"],
      addresses: [{ address, deviceId: "a", delivered }],
    }).map((w) => w.kind);

  it("have to be in the network as a whole", () => {
    expect(warnings("2001:db8:1::/80")).toEqual([]);
    expect(warnings("2001:db8:1::/48")).toEqual(["outside"]);
    expect(warnings("2001:db8:2::/64")).toEqual(["outside"]);
  });

  it("aren't judged when a source delivers them, and are sorted by their start", () => {
    expect(warnings("2001:db8:2::1", true)).toEqual([]);
    expect(["2001:db8:2::/64", "2001:db8:3::1", "192.0.2.1"].sort(compareAddresses)).toEqual([
      "192.0.2.1",
      "2001:db8:2::/64",
      "2001:db8:3::1",
    ]);
  });
});

describe("MAC addresses", () => {
  it("reads the usual spellings", () => {
    for (const text of ["00:00:5E:00:53:01", "00-00-5e-00-53-01", "0000.5e00.5301"]) {
      expect(normalizeMac(text), text).toBe("00:00:5e:00:53:01");
    }
    expect(normalizeMac("00:00:5e:00:53")).toBeNull();
  });

  it("tells made-up ones apart", () => {
    expect(isPrivateMac("02:00:5e:00:53:01")).toBe(true);
    expect(isPrivateMac("da:a1:19:00:00:01")).toBe(true);
    expect(isPrivateMac("00:00:5e:00:53:01")).toBe(false);
  });
});

describe("finding by address", () => {
  const addresses = ["192.0.2.10", "2001:db8:1::8", "2001:db8:2::/64"];
  const macs = ["00:00:5e:00:53:1a"];
  const finds = (query: string) => matchesAddress(query, addresses, macs);

  it("takes parts, whole addresses in any spelling and ranges", () => {
    for (const query of [
      "",
      " 192.0.2.1",
      ".10",
      "2001:DB8:1:0:0:0:0:8",
      "192.0.2.0/24",
      "2001:db8::/32",
      "2001:db8:2::42",
    ]) {
      expect(finds(query), query).toBe(true);
    }
    for (const query of ["192.0.3", "192.0.2.11", "198.51.100.0/24", "2001:db8:3::1", "nas"]) {
      expect(finds(query), query).toBe(false);
    }
  });

  it("takes MAC addresses and parts of them in any spelling", () => {
    for (const query of ["00:00:5E", "00-00-5e-00-53-1a", "0000.5e00.531a", "5e00531a", "53-1a"]) {
      expect(finds(query), query).toBe(true);
    }
    expect(finds("00-00-5e-00-53-1b")).toBe(false);
  });

  it("doesn't take the start of an IPv4 address for a MAC address", () => {
    expect(matchesAddress("10.0.0", ["192.0.2.1"], ["10:00:5e:00:53:01"])).toBe(false);
  });
});

describe("address spans", () => {
  const canonical = (text: string) => {
    const span = parseAddressSpan(text);
    return span && formatAddressSpan(span);
  };

  it("are written from one address to another, or to a last number", () => {
    expect(canonical(" 192.0.2.100 - 192.0.2.199 ")).toBe("192.0.2.100-192.0.2.199");
    expect(canonical("192.0.2.100–199")).toBe("192.0.2.100-192.0.2.199");
    expect(canonical("2001:db8::10-2001:0db8::ff")).toBe("2001:db8::10-2001:db8::ff");
    for (const wrong of [
      "192.0.2.100",
      "192.0.2.199-192.0.2.100",
      "192.0.2.100-300",
      "192.0.2.1-2001:db8::1",
      "192.0.2.1-2-3",
      "-",
    ]) {
      expect(canonical(wrong)).toBeNull();
    }
  });

  it("have to be in one range completely", () => {
    const span = parseAddressSpan("192.0.2.100-199");
    if (!span) throw new Error("not parsed");
    expect(spanInRanges(span, ["198.51.100.0/24", "192.0.2.0/24"])).toBe(true);
    expect(spanInRanges(span, ["192.0.2.0/25", "192.0.2.128/25"])).toBe(false);
  });
});
