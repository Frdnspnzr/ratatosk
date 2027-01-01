import { describe, expect, it } from "vitest";
import {
  type AddressUse,
  addressMap,
  addressUses,
  countOf,
  freeSpans,
  mapParts,
  mapRoleOf,
  mapSections,
  type SeenAddress,
  sectionAddresses,
  shortAddress,
} from "./address-map.ts";
import { type AddressSpan, type Cidr, formatCidr, parseAddressSpan, parseCidr } from "./net.ts";

const cidr = (text: string) => parseCidr(text) as Cidr;
const spans = (...texts: string[]) => texts.map((text) => parseAddressSpan(text) as AddressSpan);
const use = (address: string, more: Partial<AddressUse> = {}): AddressUse => ({
  address,
  role: "server",
  deviceId: "d",
  name: "",
  mac: null,
  assignment: null,
  source: null,
  gone: false,
  seenAt: null,
  ...more,
});
const build = (range: string, uses: AddressUse[] = [], dhcp: string[] = []) =>
  addressMap(cidr(range), uses, spans(...dhcp));

describe("mapRoleOf", () => {
  it("gives every device exactly one role", () => {
    expect(mapRoleOf(["switch", "access_point", "router", "internet_gateway"], false)).toBe(
      "gateway",
    );
    expect(mapRoleOf(["router", "access_point"], true)).toBe("gateway");
    expect(mapRoleOf(["router", "access_point"], false)).toBe("router");
    expect(mapRoleOf(["switch", "access_point"], false)).toBe("access_point");
    expect(mapRoleOf(["server", "storage"], false)).toBe("storage");
    expect(mapRoleOf(["client", "server"], false)).toBe("server");
    expect(mapRoleOf(["client", "appliance"], false)).toBe("appliance");
    expect(mapRoleOf(["appliance", "server"], false)).toBe("server");
    expect(mapRoleOf([], false)).toBe("unknown");
  });
});

describe("addressUses", () => {
  const entry = (address: string, mac: string | null, more: object = {}) => ({
    networkId: "n",
    mac,
    gateway: false,
    addresses: [{ address, method: "static" as const, ...more }],
  });
  const device = (name: string, ...interfaces: ReturnType<typeof entry>[]) => ({
    id: name,
    name,
    roles: ["server" as const],
    interfaces,
  });
  const seen = (address: string, more: Partial<SeenAddress> = {}): SeenAddress => ({
    address,
    mac: "m1",
    name: "host",
    source: "DNS",
    lease: null,
    seenAt: null,
    ...more,
  });
  const summary = (...args: Parameters<typeof addressUses>) =>
    addressUses(...args).map((u) => [u.address, u.deviceId, u.assignment, u.source]);

  it("tells static leases from addresses set up elsewhere", () => {
    expect(
      summary(
        "n",
        [
          device("a", entry("192.0.2.1", "m1")),
          device("b", entry("192.0.2.2", null)),
          device("c", entry("192.0.2.3", "m3")),
          device("d", { ...entry("192.0.2.4", "m4"), networkId: "other" }),
        ],
        [
          seen("192.0.2.1", { lease: "static" }),
          seen("192.0.2.2", { lease: "dynamic", mac: "m2" }),
        ],
      ),
    ).toEqual([
      ["192.0.2.1", "a", "static_lease", "DNS"],
      ["192.0.2.2", "b", "dynamic", "DNS"],
      ["192.0.2.3", "c", "static", null],
    ]);
  });

  it("adds what is not documented, unless a device has the address anyway", () => {
    const uses = summary(
      "n",
      [
        device("a", entry("192.0.2.1", "m1")),
        device("old", entry("192.0.2.5", "m5", { gone: true })),
      ],
      [
        seen("192.0.2.1", { mac: "other" }),
        seen("192.0.2.5", { mac: "m6", source: null }),
        seen("192.0.2.9", { mac: "m9", lease: "dynamic" }),
        seen("192.0.2.9", { mac: "m9", source: null }),
      ],
    );
    expect(uses).toEqual([
      ["192.0.2.1", "a", "static", null],
      ["192.0.2.5", "old", "static", null],
      ["192.0.2.5", null, null, null],
      ["192.0.2.9", null, "dynamic", "DNS"],
    ]);
  });

  it("shows a lease of somebody else next to the device that claims its address", () => {
    const uses = summary(
      "n",
      [device("a", entry("192.0.2.1", "m1"))],
      [seen("192.0.2.1", { mac: "other", lease: "dynamic" })],
    );
    expect(uses).toEqual([
      ["192.0.2.1", "a", "static", null],
      ["192.0.2.1", null, "dynamic", "DNS"],
    ]);
  });

  it("leaves out IPv6 ranges", () => {
    expect(summary("n", [device("a", entry("2001:db8::/64", null))], [])).toEqual([]);
  });
});

describe("addressMap", () => {
  it("counts every address once", () => {
    const map = build(
      "192.0.2.0/24",
      [use("192.0.2.1"), use("192.0.2.110"), use("198.51.100.1")],
      ["192.0.2.100-149", "192.0.2.150-199", "192.0.2.120-130"],
    );
    expect(map.used).toHaveLength(2);
    expect(map.reserved).toHaveLength(2);
    expect(countOf(map.dhcp)).toBe(100n);
    expect(map.dhcp).toHaveLength(1);
    const free = freeSpans(map);
    expect(countOf(free.dhcp)).toBe(99n);
    expect(countOf(free.other)).toBe(256n - 100n - 1n - 2n);
  });

  it("shows who is current, documented and most important first", () => {
    const map = build("192.0.2.0/24", [
      use("192.0.2.1", { name: "gone", role: "gateway", gone: true }),
      use("192.0.2.1", { name: "unknown", role: "unknown", deviceId: null }),
      use("192.0.2.1", { name: "client", role: "client" }),
      use("192.0.2.1", { name: "switch", role: "switch" }),
    ]);
    expect(map.uses.get(map.used[0] as bigint)?.map((u) => u.name)).toEqual([
      "switch",
      "client",
      "unknown",
      "gone",
    ]);
  });

  it("knows no reserved addresses in the smallest ranges and in IPv6", () => {
    expect(build("192.0.2.0/30").reserved).toHaveLength(2);
    expect(build("192.0.2.0/31").reserved).toEqual([]);
    expect(build("2001:db8::/120").reserved).toEqual([]);
  });
});

describe("mapSections", () => {
  const show = (map: ReturnType<typeof build>, order: "address" | "role", complete = false) =>
    mapSections(map, { order, complete }).map(
      (s) => `${s.kind} ${s.size} ${s.used}${s.collapsed ? " left out" : ""}`,
    );

  it("shows a /24 and a few more completely, in blocks", () => {
    expect(show(build("192.0.2.0/24", [use("192.0.2.1")]), "address")).toEqual(["span 256 1"]);
    expect(show(build("10.0.0.0/22", [use("10.0.1.1")]), "address")).toEqual([
      "span 256 0",
      "span 256 1",
      "span 256 0",
      "span 256 0",
    ]);
    expect(show(build("192.0.2.64/26"), "address")).toEqual(["span 64 0"]);
  });

  it("brings together what has the same role, and then what is free", () => {
    const map = build(
      "192.0.2.0/24",
      [
        use("192.0.2.9", { role: "client" }),
        use("192.0.2.1", { role: "gateway" }),
        use("192.0.2.5", { role: "client" }),
      ],
      ["192.0.2.100-199"],
    );
    expect(show(map, "role")).toEqual([
      "gateway 1 1",
      "client 2 2",
      "reserved 2 0",
      "free_dhcp 100 0",
      "free 151 0",
    ]);
  });

  it("shortens a big range to what is in use and the ends of its DHCP range", () => {
    const map = build(
      "10.0.0.0/16",
      [use("10.0.0.1"), use("10.0.0.40"), use("10.0.9.7")],
      ["10.0.20.0-10.0.29.255"],
    );
    expect(show(map, "address")).toEqual([
      "span 48 2",
      "span 2256 0 left out",
      "span 16 1",
      "span 2800 0 left out",
      "span 16 0",
      "span 2528 0 left out",
      "span 16 0",
      "span 57856 0 left out",
    ]);
    expect(show(map, "role")).toEqual([
      "server 3 3",
      "reserved 2 0",
      "free_dhcp 2560 0 left out",
      "free 62971 0 left out",
    ]);
    const all = mapSections(map, { order: "address", complete: true });
    expect(all).toHaveLength(256);
    expect(countOf(all.flatMap((s) => s.spans))).toBe(65536n);
  });

  it("only lists the used addresses of a range nobody can draw", () => {
    const map = build("2001:db8::/64", [use("2001:db8::1"), use("2001:db8::abcd:1")]);
    expect(show(map, "address", true)).toEqual(["used 2 2"]);
    expect(show(build("2001:db8::/64"), "address")).toEqual([]);
  });
});

describe("sectionAddresses", () => {
  it("counts on across the spans of a section", () => {
    const map = build("192.0.2.0/29", [use("192.0.2.3")]);
    const [, , free] = mapSections(map, { order: "role", complete: false });
    const last = (from: number, count: number) =>
      sectionAddresses(free as NonNullable<typeof free>, from, count).map((v) => Number(v & 255n));
    expect(last(0, 3)).toEqual([1, 2, 4]);
    expect(last(3, 3)).toEqual([5, 6]);
  });
});

describe("parts and labels", () => {
  it("splits only what is too long, and keeps the reserved addresses of the whole", () => {
    expect(mapParts(cidr("10.0.0.0/12"))).toHaveLength(1);
    const range = cidr("10.0.0.0/10");
    const parts = mapParts(range);
    expect(parts.map(formatCidr)).toEqual([
      "10.0.0.0/12",
      "10.16.0.0/12",
      "10.32.0.0/12",
      "10.48.0.0/12",
    ]);
    expect(parts.map((part) => addressMap(part, [], [], range).reserved.length)).toEqual([
      1, 0, 0, 1,
    ]);
  });

  it("shortens addresses to what differs", () => {
    const short = (range: string, address: string) =>
      shortAddress(cidr(range), cidr(`${address}/${address.includes(":") ? 128 : 32}`).value);
    expect(short("192.0.2.0/24", "192.0.2.10")).toBe("10");
    expect(short("192.0.2.4/30", "192.0.2.6")).toBe("6");
    expect(short("10.0.0.0/20", "10.0.3.10")).toBe("3.10");
    expect(short("10.0.0.0/8", "10.1.3.10")).toBe("1.3.10");
    expect(short("2001:db8::/120", "2001:db8::1f")).toBe("1f");
    expect(short("2001:db8::/64", "2001:db8::1f")).toBe("2001:db8::1f");
  });
});
