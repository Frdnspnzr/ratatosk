import { describe, expect, it } from "vitest";
import { scanRanges } from "./discovery.ts";
import { moneyToInput, parseMoney } from "./money.ts";
import { searchEntries } from "./search.ts";

describe("scanRanges", () => {
  const mac = "00:00:5e:00:53:01";

  it("takes the IPv4 networks of interfaces that do ARP, up to a /22", () => {
    expect(
      scanRanges([
        { name: "eth0", mac, addresses: ["192.0.2.10/24", "2001:db8::1/64"] },
        { name: "eth1", mac, addresses: ["198.18.5.7/16"] },
        { name: "tailscale0", mac: null, addresses: ["198.51.100.1/24"] },
        { name: "ptp", mac, addresses: ["203.0.113.1/32"] },
      ]),
    ).toEqual(["192.0.2.0/24", "198.18.4.0/22"]);
  });
});

describe("money", () => {
  it("is read as minor units of its currency", () => {
    expect(parseMoney("1299.9", "EUR")).toBe(129990);
    expect(parseMoney("19,99", "EUR")).toBe(1999);
    expect(parseMoney("500", "JPY")).toBe(500);
    expect(parseMoney("1.999", "EUR")).toBeNull();
    expect(parseMoney("-1", "EUR")).toBeNull();
    expect(moneyToInput(1999, "EUR")).toBe("19.99");
  });
});

describe("searchEntries", () => {
  const entries = [
    { name: "nas", terms: ["192.0.2.20", "00:00:5e:00:53:20"] },
    { name: "Router", terms: ["192.0.2.1", "gateway.example.com"] },
    { name: "old router", terms: [] },
  ];
  const names = (query: string) => searchEntries(entries, query).map((entry) => entry.name);

  it("finds by name first, then by address, MAC address and hostname", () => {
    expect(names("rout")).toEqual(["Router", "old router"]);
    expect(names("192.0.2.2")).toEqual(["nas"]);
    expect(names("00-00-5E-00-53-20")).toEqual(["nas"]);
    expect(names("gateway.ex")).toEqual(["Router"]);
    expect(names("zzz")).toEqual([]);
  });
});
