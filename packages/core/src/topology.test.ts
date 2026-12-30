import { describe, expect, it } from "vitest";
import type { DeviceRole } from "./inventory.ts";
import { logicalMap, MAX_WAYS, physicalMap, type Topology, waysToInternet } from "./topology.ts";

type Device = Topology["devices"][number];

const device = (id: string, roles: DeviceRole[] = ["client"], more: Partial<Device> = {}) => ({
  id,
  name: id,
  form: "physical" as const,
  roles,
  runsOnDeviceId: null,
  runsOnClusterId: null,
  currentNodeId: null,
  nodeOfId: null,
  interfaces: [],
  ...more,
});
const end = (id: string) => ({
  type: ["line", "socket", "panel"].includes(id) ? ("point" as const) : ("device" as const),
  id,
});
const link = (a: string, b: string, kind: "cable" | "wireless" = "cable") => ({
  id: `${a}-${b}-${kind}`,
  kind,
  a: end(a),
  b: end(b),
});
const line = { id: "line", name: "line", kind: "provider_line" as const };
const topology = (parts: Partial<Topology>): Topology => ({
  devices: [],
  connectionPoints: [line],
  connections: [],
  wifis: [],
  ...parts,
});
const shown = (way: { id: string; via: string | null }[] | undefined | null) =>
  way?.map((step) => (step.via ? `${step.via} ${step.id}` : step.id));

describe("waysToInternet", () => {
  it("goes over cable, switch, cable, access point, mesh, router and provider line", () => {
    const { ways, more } = waysToInternet(
      topology({
        devices: [
          device("console"),
          device("switch", ["switch"]),
          device("ap", ["access_point"]),
          device("router", ["router", "access_point"]),
        ],
        connections: [
          link("console", "switch"),
          link("switch", "ap"),
          link("ap", "router", "wireless"),
          link("line", "router"),
        ],
      }),
      "console",
    );
    expect(ways.map(shown)).toEqual([
      ["console", "cable switch", "cable ap", "wireless router", "cable line"],
    ]);
    expect(more).toBe(false);
  });

  it("goes over Wi-Fi and lists the other ways, shortest first", () => {
    const { ways } = waysToInternet(
      topology({
        devices: [
          device("phone", ["client"], { interfaces: [{ networkId: "lan", wifiId: "w" }] }),
          device("ap", ["access_point"]),
          device("router", ["router", "access_point"]),
        ],
        connections: [link("ap", "router"), link("router", "line")],
        wifis: [{ id: "w", ssid: "Home", accessPointIds: ["ap", "router"] }],
      }),
      "phone",
    );
    expect(ways.map(shown)).toEqual([
      ["phone", "wifi router", "cable line"],
      ["phone", "wifi ap", "cable router", "cable line"],
    ]);
    expect(ways[0]?.[1]?.wifiId).toBe("w");
  });

  it("doesn't lead through a device that passes nothing on", () => {
    const { ways, end: reached } = waysToInternet(
      topology({
        devices: [device("pc"), device("nas", ["server"]), device("router", ["router"])],
        connections: [link("pc", "nas"), link("nas", "router"), link("router", "line")],
      }),
      "pc",
    );
    expect(ways).toEqual([]);
    expect(shown(reached)).toEqual(["pc", "cable nas"]);
  });

  it("says where it ends, at the router if there is one", () => {
    const { end: reached } = waysToInternet(
      topology({
        devices: [device("pc"), device("switch", ["switch"]), device("router", ["router"])],
        connections: [link("pc", "switch"), link("switch", "router")],
      }),
      "pc",
    );
    expect(shown(reached)).toEqual(["pc", "cable switch", "cable router"]);
    expect(shown(waysToInternet(topology({ devices: [device("pc")] }), "pc").end)).toEqual(["pc"]);
  });

  it("starts at the host of a virtual device, and passes a host of a virtual router", () => {
    const virtual = { form: "virtual" as const };
    const setup = topology({
      devices: [
        device("pve", ["server"], { nodeOfId: "c" }),
        device("vm", ["server"], { ...virtual, runsOnClusterId: "c" }),
        device("firewall", ["router"], { ...virtual, runsOnDeviceId: "pve" }),
        device("pc"),
      ],
      connections: [link("pve", "line"), link("pc", "pve")],
    });
    expect(shown(waysToInternet(setup, "vm").ways[0])).toEqual(["vm", "runs_on pve", "cable line"]);
    expect(shown(waysToInternet(setup, "pc").ways[0])).toEqual(["pc", "cable pve", "cable line"]);
  });

  it("passes wall sockets and patch panels, and counts parallel cables as one way", () => {
    const { ways } = waysToInternet(
      topology({
        devices: [device("pc"), device("router", ["router"])],
        connectionPoints: [
          line,
          { id: "socket", name: "socket", kind: "wall_socket" },
          { id: "panel", name: "panel", kind: "patch_panel" },
        ],
        connections: [
          link("pc", "socket"),
          link("socket", "panel"),
          link("panel", "router"),
          { ...link("panel", "router"), id: "second" },
          link("router", "line"),
        ],
      }),
      "pc",
    );
    expect(ways).toHaveLength(1);
    expect(ways[0]).toHaveLength(5);
  });

  it("lists only so many ways of a full mesh", () => {
    const aps = Array.from({ length: 8 }, (_, i) => `ap${i}`);
    const { ways, more } = waysToInternet(
      topology({
        devices: aps.map((id) => device(id, ["access_point"])),
        connections: [
          ...aps.flatMap((a, i) => aps.slice(i + 1).map((b) => link(a, b, "wireless"))),
          link("ap7", "line"),
        ],
      }),
      "ap0",
    );
    expect(ways).toHaveLength(MAX_WAYS);
    expect(more).toBe(true);
    expect(shown(ways[0])).toEqual(["ap0", "wireless ap7", "cable line"]);
  });
});

describe("maps", () => {
  const setup = topology({
    devices: [
      device("phone", ["client"], { interfaces: [{ networkId: "lan", wifiId: "w" }] }),
      device("router", ["router"], { interfaces: [{ networkId: "lan", wifiId: null }] }),
      device("drawer"),
    ],
    connections: [link("router", "line")],
    wifis: [{ id: "w", ssid: "Home", accessPointIds: ["router"] }],
  });

  it("draws Wi-Fi as one thing, with the internet side first", () => {
    const map = physicalMap(setup);
    expect(map.nodes.map((node) => node.id).sort()).toEqual(["line", "phone", "router", "w"]);
    expect(map.edges.map((e) => `${e.source}>${e.target} ${e.kind}`)).toEqual([
      "line>router cable",
      "router>w wifi",
      "w>phone wifi",
    ]);
    expect(map.unconnected.map((d) => d.id)).toEqual(["drawer"]);
  });

  it("shows who is in which network", () => {
    const map = logicalMap(setup, [{ id: "lan", name: "LAN", kind: "lan" }]);
    expect(map.edges.map((e) => e.target)).toEqual(["phone", "router"]);
    expect(map.unconnected.map((d) => d.id)).toEqual(["drawer"]);
  });
});
