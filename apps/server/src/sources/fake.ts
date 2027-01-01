/** Invented answers of the systems sources read, for tests and the demo. */
import type { DnsAnswer } from "@ratatosk/core";
import type { SourceConnector } from "./connect.ts";

export interface FakeGuest {
  vmid: number;
  name: string;
  type: "qemu" | "lxc";
  node: string;
  status: "running" | "stopped";
  mac: string;
  address: string;
  ipv6?: string;
  cpu: number;
  memory: number;
  disk: number;
}

export interface FakeInfrastructure {
  permissions: string[];
  cluster: string | null;
  nodes: { name: string; ip: string; ipv6?: string; online: boolean }[];
  guests: FakeGuest[];
  leases: { mac: string; ip: string; hostname: string; static: boolean }[];
  /** What the DHCP server hands out. */
  dhcpRange?: { start: string; end: string };
  hetzner?: FakeHetzner;
  healthchecks?: { name: string; status: string }[];
  /** `endpoints` without ports. */
  tailscale?: { id: string; name: string; addresses: string[]; endpoints: string[] }[];
}

export interface FakeHetzner {
  networks: { id: number; name: string; range: string }[];
  servers: {
    id: number;
    name: string;
    status: "running" | "off";
    publicIp: string;
    publicIpv6?: string;
    privateNets: { network: number; ip: string; mac: string }[];
    cores: number;
    /** Percent of all cores together. */
    cpu: number;
    /** Bytes per second. */
    in: number;
    out: number;
  }[];
  volumes: { id: number; name: string; server: number | null; sizeGb: number }[];
  storageBoxes: { id: number; name: string; size: number; used: number }[];
}

const page = (key: string, items: unknown[]) =>
  Response.json({ [key]: items, meta: { pagination: { next_page: null } } });

function hetzner(world: FakeHetzner, path: string): Response {
  const metrics = path.match(/^\/v1\/servers\/(\d+)\/metrics$/);
  if (metrics) {
    const server = world.servers.find((s) => s.id === Number(metrics[1]));
    if (!server) return new Response("{}", { status: 404 });
    const series = (value: number) => ({ values: [[0, String(value)]] });
    return Response.json({
      metrics: {
        time_series: {
          cpu: series(server.cpu * server.cores),
          "network.0.bandwidth.in": series(server.in),
          "network.0.bandwidth.out": series(server.out),
        },
      },
    });
  }
  if (path === "/v1/servers") {
    return page(
      "servers",
      world.servers.map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        public_net: {
          ipv4: { ip: s.publicIp },
          ipv6: s.publicIpv6 ? { ip: s.publicIpv6 } : null,
        },
        private_net: s.privateNets.map((n) => ({
          network: n.network,
          ip: n.ip,
          mac_address: n.mac,
        })),
        server_type: { cores: s.cores },
      })),
    );
  }
  if (path === "/v1/networks") {
    return page(
      "networks",
      world.networks.map((n) => ({ id: n.id, name: n.name, ip_range: n.range })),
    );
  }
  if (path === "/v1/volumes") {
    return page(
      "volumes",
      world.volumes.map((v) => ({
        id: v.id,
        name: v.name,
        status: "available",
        server: v.server,
        size: v.sizeGb,
      })),
    );
  }
  if (path === "/v1/storage_boxes") {
    return page(
      "storage_boxes",
      world.storageBoxes.map((b) => ({
        id: b.id,
        name: b.name,
        status: "active",
        storage_box_type: { size: b.size },
        stats: { size: b.used },
      })),
    );
  }
  return new Response("{}", { status: 404 });
}

const GB = 1024 ** 3;

function proxmox(world: FakeInfrastructure, path: string): unknown {
  if (path === "/access/permissions") {
    return { "/": Object.fromEntries(world.permissions.map((p) => [p, 1])) };
  }
  if (path === "/cluster/status") {
    return [
      ...(world.cluster ? [{ type: "cluster", name: world.cluster }] : []),
      ...world.nodes.map((n) => ({ type: "node", name: n.name, ip: n.ip })),
    ];
  }
  if (path === "/cluster/resources") {
    return [
      ...world.nodes.map((n) => ({
        type: "node",
        node: n.name,
        status: n.online ? "online" : "offline",
        cpu: 0.2,
        mem: 8 * GB,
        maxmem: 32 * GB,
        disk: 20 * GB,
        maxdisk: 100 * GB,
      })),
      ...world.guests.map((g) => ({
        type: g.type,
        vmid: g.vmid,
        name: g.name,
        node: g.node,
        status: g.status,
        cpu: g.cpu / 100,
        mem: (g.memory / 100) * 4 * GB,
        maxmem: 4 * GB,
        disk: g.type === "lxc" ? (g.disk / 100) * 10 * GB : 0,
        maxdisk: 10 * GB,
      })),
    ];
  }
  const node = world.nodes.find((n) => path === `/nodes/${n.name}/network`);
  if (node) return [{ iface: "vmbr0", address: node.ip, address6: node.ipv6 }, { iface: "eno1" }];
  const match = path.match(/^\/nodes\/[^/]+\/(qemu|lxc)\/(\d+)\/(.*)$/);
  const guest = world.guests.find((g) => g.vmid === Number(match?.[2]));
  if (!guest) return undefined;
  const nic = {
    "hardware-address": guest.mac,
    "ip-addresses": [guest.address, guest.ipv6 ?? "fe80::1"].map((ip) => ({ "ip-address": ip })),
  };
  switch (match?.[3]) {
    case "config":
      return guest.type === "qemu"
        ? { net0: `virtio=${guest.mac.toUpperCase()},bridge=vmbr0` }
        : { net0: `name=eth0,bridge=vmbr0,hwaddr=${guest.mac.toUpperCase()},ip=dhcp` };
    case "interfaces":
      return [
        {
          name: "eth0",
          hwaddr: guest.mac,
          inet: `${guest.address}/24`,
          inet6: guest.ipv6 && `${guest.ipv6}/64`,
        },
      ];
    case "agent/network-get-interfaces":
      return { result: [nic] };
    case "agent/get-fsinfo":
      return {
        result: [
          {
            name: "sda1",
            type: "ext4",
            "total-bytes": 10 * GB,
            "used-bytes": (guest.disk / 100) * 10 * GB,
          },
        ],
      };
    default:
      return undefined;
  }
}

/** A `fetch` that answers like the systems would about `world`, which may change. */
export function fakeFetch(world: FakeInfrastructure): typeof fetch {
  return async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname.startsWith("/api2/json")) {
      const data = proxmox(world, pathname.slice("/api2/json".length));
      return data === undefined ? new Response("{}", { status: 500 }) : Response.json({ data });
    }
    if (pathname.startsWith("/v1/") && world.hetzner) return hetzner(world.hetzner, pathname);
    if (pathname === "/api/v3/checks/" && world.healthchecks) {
      return Response.json({
        checks: world.healthchecks.map(({ name, status }) => ({
          name,
          status,
          unique_key: `key-${name}`,
        })),
      });
    }
    if (pathname === "/api/v2/oauth/token" && world.tailscale) {
      return Response.json({ access_token: "token", scope: "devices:core:read" });
    }
    if (pathname === "/api/v2/tailnet/-/devices" && world.tailscale) {
      return Response.json({
        devices: world.tailscale.map(({ id, name, addresses, endpoints }) => ({
          nodeId: id,
          name: `${name}.tailnet.example.com`,
          hostname: name,
          addresses,
          clientConnectivity: {
            endpoints: endpoints.map((ip) => (ip.includes(":") ? `[${ip}]:41641` : `${ip}:41641`)),
          },
        })),
      });
    }
    if (pathname === "/control/dhcp/status") {
      const lease = ({ mac, ip, hostname }: FakeInfrastructure["leases"][number]) => ({
        mac,
        ip,
        hostname,
      });
      return Response.json({
        enabled: true,
        v4: {
          range_start: world.dhcpRange?.start ?? "",
          range_end: world.dhcpRange?.end ?? "",
        },
        leases: world.leases.filter((l) => !l.static).map(lease),
        static_leases: world.leases.filter((l) => l.static).map(lease),
      });
    }
    return new Response("{}", { status: 404 });
  };
}

/** A resolver that knows exactly `records`. */
export const fakeDns =
  (records: Record<string, DnsAnswer>) =>
  async (name: string): Promise<DnsAnswer> =>
    records[name] ?? { addresses: [], cnames: [] };

export const fakeConnector = (world: FakeInfrastructure): SourceConnector => ({
  fetch: () => fakeFetch(world),
  inspect: async () => {
    throw new Error("made-up servers have no certificate");
  },
});
