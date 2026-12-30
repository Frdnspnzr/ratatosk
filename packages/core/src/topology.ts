/**
 * What is physically connected to what (ADR 0110): connections, connection points and Wi-Fi, the
 * way from a device to the internet, and what the map draws.
 */
import type { DeviceForm, DeviceRole, NetworkKind } from "./inventory.ts";

export const CONNECTION_KINDS = ["cable", "wireless"] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];

export const CONNECTION_POINT_KINDS = ["wall_socket", "patch_panel", "provider_line"] as const;
export type ConnectionPointKind = (typeof CONNECTION_POINT_KINDS)[number];

/** One end of a connection: a device or a connection point. */
export interface ConnectionEnd {
  type: "device" | "point";
  id: string;
}

export interface Topology {
  devices: readonly {
    id: string;
    name: string;
    form: DeviceForm;
    roles: readonly DeviceRole[];
    runsOnDeviceId: string | null;
    runsOnClusterId: string | null;
    currentNodeId: string | null;
    nodeOfId: string | null;
    interfaces: readonly { networkId: string; wifiId: string | null }[];
  }[];
  connectionPoints: readonly { id: string; name: string; kind: ConnectionPointKind }[];
  connections: readonly {
    id: string;
    kind: ConnectionKind;
    a: ConnectionEnd;
    b: ConnectionEnd;
  }[];
  wifis: readonly { id: string; ssid: string; accessPointIds: readonly string[] }[];
}

/** How one step of a way is reached from the one before. */
export type Via = "cable" | "wireless" | "wifi" | "runs_on";

export interface WayStep {
  type: "device" | "point";
  id: string;
  /** Null for the first step. */
  via: Via | null;
  /** The Wi-Fi it goes over, if `via` is `wifi`. */
  wifiId?: string;
}

export interface Ways {
  /** Ways to a provider line, the shortest first. */
  ways: WayStep[][];
  /** There are more than are listed. */
  more: boolean;
  /** Without a way: how far it gets. Ends at the device itself when nothing leads on. */
  end: WayStep[] | null;
}

export const MAX_WAYS = 5;
/** Bounds the search for other ways in a densely meshed network. */
const MAX_PATHS = 20_000;

/** Devices with one of these pass traffic on, so a way can lead through them. */
const FORWARDING: readonly DeviceRole[] = ["router", "internet_gateway", "switch", "access_point"];

interface Edge {
  to: string;
  type: "device" | "point";
  via: Via;
  wifiId?: string;
}

const VIA_ORDER: Record<Via, number> = { runs_on: 0, cable: 1, wireless: 2, wifi: 3 };

function buildGraph(topology: Topology) {
  const { devices, connectionPoints, connections, wifis } = topology;
  const names = new Map<string, string>(
    [...devices, ...connectionPoints].map((thing) => [thing.id, thing.name]),
  );
  const links = new Map<string, Edge[]>();
  const link = (from: string, edge: Edge) => {
    if (!names.has(from) || !names.has(edge.to) || from === edge.to) return;
    links.set(from, [...(links.get(from) ?? []), edge]);
  };
  const both = (a: ConnectionEnd, b: ConnectionEnd, via: Via, wifiId?: string) => {
    const extra = wifiId ? { wifiId } : {};
    link(a.id, { to: b.id, type: b.type, via, ...extra });
    link(b.id, { to: a.id, type: a.type, via, ...extra });
  };
  for (const connection of connections) both(connection.a, connection.b, connection.kind);
  const accessPoints = new Map(wifis.map((wifi) => [wifi.id, wifi.accessPointIds]));
  for (const device of devices) {
    for (const { wifiId } of device.interfaces) {
      for (const accessPoint of (wifiId && accessPoints.get(wifiId)) || []) {
        both(
          { type: "device", id: device.id },
          { type: "device", id: accessPoint },
          "wifi",
          wifiId as string,
        );
      }
    }
  }

  // A virtual device's way starts where it runs; this leads up only.
  const runsOn = new Map<string, Edge[]>();
  for (const device of devices) {
    if (device.form !== "virtual") continue;
    const host = device.runsOnDeviceId ?? device.currentNodeId;
    const hosts = host
      ? [host]
      : devices
          .filter((d) => device.runsOnClusterId && d.nodeOfId === device.runsOnClusterId)
          .map((d) => d.id);
    runsOn.set(
      device.id,
      hosts.flatMap((to) =>
        names.has(to) ? [{ to, type: "device" as const, via: "runs_on" as const }] : [],
      ),
    );
  }

  // A device carries the traffic of a router or switch that runs on it.
  const forwards = new Set<string>();
  for (const device of devices) {
    if (!device.roles.some((role) => FORWARDING.includes(role))) continue;
    forwards.add(device.id);
    for (const { to } of runsOn.get(device.id) ?? []) forwards.add(to);
  }
  const points = new Map(connectionPoints.map((point) => [point.id, point.kind]));

  const sort = (edges: Edge[]) =>
    edges.sort(
      (a, b) =>
        VIA_ORDER[a.via] - VIA_ORDER[b.via] ||
        (names.get(a.to) as string).localeCompare(names.get(b.to) as string),
    );
  for (const edges of links.values()) sort(edges);
  for (const edges of runsOn.values()) sort(edges);

  /** Where a way can go on from its last step. */
  const next = (path: readonly WayStep[]): Edge[] => {
    const last = path[path.length - 1] as WayStep;
    // Still climbing from the start through what it runs on.
    const climbing = path.every((step) => step.via === null || step.via === "runs_on");
    const kind = points.get(last.id);
    if (kind === "provider_line" && path.length > 1) return [];
    const passes = climbing || kind !== undefined || forwards.has(last.id);
    if (!passes) return [];
    return [...((climbing && runsOn.get(last.id)) || []), ...(links.get(last.id) ?? [])];
  };

  return { names, points, next };
}

const stepOf = ({ to, type, via, wifiId }: Edge): WayStep => ({
  type,
  id: to,
  via,
  ...(wifiId && { wifiId }),
});

/** The ways from a device to a provider line (RTK-21), over cables, wireless links and Wi-Fi. */
export function waysToInternet(topology: Topology, deviceId: string): Ways {
  const { names, points, next } = buildGraph(topology);
  const start: WayStep[] = [{ type: "device", id: deviceId, via: null }];
  const arrived = (path: readonly WayStep[]) =>
    points.get((path[path.length - 1] as WayStep).id) === "provider_line";

  // Breadth first, each thing once: the shortest way, or everything that can be reached.
  const reached = [start];
  const seen = new Set([deviceId]);
  let shortest: WayStep[] | null = null;
  for (let i = 0; i < reached.length && !shortest; i++) {
    const path = reached[i] as WayStep[];
    for (const edge of next(path)) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      const longer = [...path, stepOf(edge)];
      reached.push(longer);
      if (arrived(longer)) {
        shortest = longer;
        break;
      }
    }
  }

  if (!shortest) return { ways: [], more: false, end: deadEnd(topology, reached, names) };

  // Then every way, shortest first, without passing anything twice.
  const ways: WayStep[][] = [];
  const found = new Set<string>();
  const queue = [start];
  for (let i = 0; i < queue.length && ways.length <= MAX_WAYS; i++) {
    const path = queue[i] as WayStep[];
    for (const edge of next(path)) {
      if (path.some((step) => step.id === edge.to)) continue;
      const longer = [...path, stepOf(edge)];
      if (arrived(longer)) {
        // Two cables between the same ends are not two ways.
        const key = longer.map((step) => `${step.id}:${step.via}`).join(" ");
        if (!found.has(key)) ways.push(longer);
        found.add(key);
      } else if (queue.length < MAX_PATHS) {
        queue.push(longer);
      }
    }
  }
  if (ways.length === 0) ways.push(shortest);
  return { ways: ways.slice(0, MAX_WAYS), more: ways.length > MAX_WAYS, end: null };
}

/** Where the documentation most likely stops: at a gateway or router, or else the farthest thing. */
function deadEnd(
  topology: Topology,
  paths: readonly WayStep[][],
  names: ReadonlyMap<string, string>,
): WayStep[] {
  const roles = new Map(topology.devices.map((device) => [device.id, device.roles]));
  const rank = (path: readonly WayStep[]) => {
    const own = roles.get((path[path.length - 1] as WayStep).id);
    return own?.includes("internet_gateway") ? 2 : own?.includes("router") ? 1 : 0;
  };
  const name = (path: readonly WayStep[]) => names.get((path[path.length - 1] as WayStep).id) ?? "";
  return [...paths].sort(
    (a, b) => rank(b) - rank(a) || b.length - a.length || name(a).localeCompare(name(b)),
  )[0] as WayStep[];
}

// --- Map (RTK-22) ----------------------------------------------------------------

export interface MapNode {
  id: string;
  type: "device" | "point" | "wifi" | "network";
  name: string;
}

export interface MapEdge {
  id: string;
  /** `source` is nearer the internet, which the layout puts first. */
  source: string;
  target: string;
  kind: ConnectionKind | "wifi" | "interface";
}

export interface NetworkMap {
  nodes: MapNode[];
  edges: MapEdge[];
  /** Devices with nothing to draw them with. */
  unconnected: { id: string; name: string }[];
}

/** Cables, wireless links and Wi-Fi. A Wi-Fi is drawn as one thing between devices. */
export function physicalMap(topology: Topology): NetworkMap {
  const all: MapNode[] = [
    ...topology.devices.map(({ id, name }) => ({ id, name, type: "device" as const })),
    ...topology.connectionPoints.map(({ id, name }) => ({ id, name, type: "point" as const })),
    ...topology.wifis.map(({ id, ssid }) => ({ id, name: ssid, type: "wifi" as const })),
  ];
  const known = new Set(all.map((node) => node.id));
  const links: Omit<MapEdge, "id">[] = topology.connections.map(({ a, b, kind }) => ({
    source: a.id,
    target: b.id,
    kind,
  }));
  for (const wifi of topology.wifis) {
    for (const source of wifi.accessPointIds) {
      links.push({ source, target: wifi.id, kind: "wifi" });
    }
    for (const device of topology.devices) {
      if (device.interfaces.some((entry) => entry.wifiId === wifi.id)) {
        links.push({ source: wifi.id, target: device.id, kind: "wifi" });
      }
    }
  }
  const usable = links.filter((l) => known.has(l.source) && known.has(l.target));

  // Distance from the provider lines (or else the gateways) says which end comes first.
  const roots = topology.connectionPoints
    .filter((p) => p.kind === "provider_line")
    .map((p) => p.id);
  if (roots.length === 0) {
    roots.push(
      ...topology.devices.filter((d) => d.roles.includes("internet_gateway")).map((d) => d.id),
    );
  }
  const depth = new Map(roots.map((id) => [id, 0]));
  const queue = [...roots];
  for (const id of queue) {
    for (const { source, target } of usable) {
      const other = source === id ? target : target === id ? source : null;
      if (other && !depth.has(other)) {
        depth.set(other, (depth.get(id) as number) + 1);
        queue.push(other);
      }
    }
  }
  const far = (id: string) => depth.get(id) ?? Number.MAX_SAFE_INTEGER;
  const edges = usable.map((l, i) => ({
    ...l,
    ...(far(l.target) < far(l.source) && { source: l.target, target: l.source }),
    id: `${i}`,
  }));

  const linked = new Set(edges.flatMap((edge) => [edge.source, edge.target]));
  return {
    nodes: all.filter((node) => linked.has(node.id)),
    edges,
    // A virtual device is inside its host, and a rented one isn't wired by anyone here.
    unconnected: topology.devices
      .filter((device) => device.form === "physical" && !linked.has(device.id))
      .map(({ id, name }) => ({ id, name })),
  };
}

/** Networks and who is in them. */
export function logicalMap(
  topology: Topology,
  networks: readonly { id: string; name: string; kind: NetworkKind }[],
): NetworkMap {
  const edges: MapEdge[] = networks.flatMap((network) =>
    topology.devices
      .filter((device) => device.interfaces.some((entry) => entry.networkId === network.id))
      .map((device) => ({
        id: `${network.id} ${device.id}`,
        source: network.id,
        target: device.id,
        kind: "interface" as const,
      })),
  );
  const linked = new Set(edges.map((edge) => edge.target));
  return {
    nodes: [
      ...networks.map(({ id, name }) => ({ id, name, type: "network" as const })),
      ...topology.devices
        .filter((device) => linked.has(device.id))
        .map(({ id, name }) => ({ id, name, type: "device" as const })),
    ],
    edges,
    unconnected: topology.devices
      .filter((device) => !linked.has(device.id))
      .map(({ id, name }) => ({ id, name })),
  };
}
