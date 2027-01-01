/**
 * The demo data set (docs/development.md#demo-instance). Pure and deterministic: the same `today`
 * gives the same data, and every date is relative to it, so a fresh seed always looks current.
 * `seed.ts` loads it through the API.
 *
 * An app adds its domain data per workspace here (and loads it in `seed.ts`) instead of clicking
 * data together for screenshots or reviews.
 */

import {
  type AddressMethod,
  type ChannelKind,
  type ChannelRules,
  type CheckConfig,
  type CheckOutcome,
  type ConnectionKind,
  type ConnectionPointKind,
  DEFAULT_RULES,
  type DeviceForm,
  type DeviceRole,
  type DnsAnswer,
  type FoundHost,
  type HardwareCondition,
  type NetworkKind,
  type ProbeReport,
  type StorageKind,
} from "@ratatosk/core";
import type { FakeInfrastructure } from "../sources/fake.ts";

export interface DemoWorkspace {
  name: string;
  /** "Home" exists already; these come on top. */
  locations: string[];
  networks: DemoNetwork[];
  hardware: DemoHardware[];
  devices: DemoDevice[];
  connectionPoints: DemoConnectionPoint[];
  wifis: DemoWifi[];
  connections: DemoConnection[];
  clusters: DemoCluster[];
  /** A service comes after the one it runs in or is managed by. */
  services: DemoService[];
  storages: DemoStorage[];
  checks: DemoCheck[];
}

export interface DemoConnectionPoint {
  name: string;
  kind: ConnectionPointKind;
  location: string;
}

/** Ends are the names of devices or connection points. */
export interface DemoConnection {
  a: string;
  b: string;
  kind?: ConnectionKind;
  cableType?: string;
  lengthCm?: number;
  color?: string;
  hardware?: string;
}

export interface DemoWifi {
  ssid: string;
  network: string;
  accessPoints: string[];
}

export interface DemoCluster {
  name: string;
  nodes: string[];
}

export interface DemoService {
  name: string;
  /** The device it runs on, or else `parent`. */
  host?: string;
  parent?: string;
  managedBy?: string;
  urls?: string[];
}

export interface DemoStorage {
  name: string;
  kind: StorageKind;
  /** The device or cluster it is attached to; without one it stands alone. */
  device?: string;
  cluster?: string;
  location?: string;
  /** In GB. */
  capacity?: number;
  usedBy?: string[];
}

/** A check of a device or service, and what the demo's probe answers to it. */
export interface DemoCheck {
  device?: string;
  service?: string;
  config: CheckConfig;
  outcome: CheckOutcome;
  message: string;
}

export interface DemoNetwork {
  name: string;
  kind: Exclude<NetworkKind, "internet">;
  ranges: string[];
  /** Where no source says it. */
  dhcpRanges?: string[];
}

export interface DemoHardware {
  /** How devices refer to it. */
  key: string;
  category: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  purchaseDate?: string;
  priceMinor?: number;
  currency?: string;
  seller?: string;
  warrantyEnd?: string;
  location: string;
  condition?: HardwareCondition;
  quantity?: number;
}

export interface DemoDevice {
  name: string;
  form: DeviceForm;
  roles: DeviceRole[];
  location: string;
  hardware?: string;
  notes?: string;
  /** For virtual devices: the cluster they run on, and the node they are on. */
  cluster?: string;
  currentNode?: string;
  interfaces: {
    network: string;
    wifi?: string;
    name?: string;
    mac?: string;
    hostname?: string;
    gateway?: boolean;
    addresses: [address: string, method: AddressMethod][];
  }[];
}

export interface DemoPerson {
  name: string;
  email: string;
  password: string;
}

export interface DemoSource {
  kind: "proxmox" | "adguard" | "hetzner" | "healthchecks" | "tailscale";
  name: string;
  /** Left out for fixed services. */
  url?: string;
  username?: string;
  secret: string;
}

export interface DemoDomain {
  name: string;
  /** The name of a service or device, or fixed values. */
  expects: { service: string } | { device: string } | { addresses: string[] } | { cname: string };
  resolver?: string;
}

export interface DemoDataset {
  /** Owner of the instance and of both workspaces. */
  owner: DemoPerson;
  /** Joins the main workspace as an editor (not in single-person mode). */
  partner: DemoPerson;
  /** An open invitation to the main workspace (not in single-person mode). */
  invitation: { email: string; role: "viewer" };
  /** In single-person mode: the owner's only workspace. */
  main: DemoWorkspace;
  /** What the simulated probe reports: the demo must not show the machine it runs on. */
  probe: Omit<ProbeReport, "version" | "canScan">;
  /** What a scan finds in the demo, and which of them the owner has ignored. */
  scan: { hosts: FoundHost[]; ignored: string[] };
  /** What the demo's Proxmox VE, AdGuard Home and Hetzner say, and how they are set up. */
  infrastructure: FakeInfrastructure;
  sources: DemoSource[];
  /** Invented; the demo runs no job that would send to them. */
  channels: DemoChannel[];
  domains: DemoDomain[];
  /** What the demo's DNS answers; names not listed don't exist. */
  dns: Record<string, DnsAnswer>;
  /** Not in single-person mode. */
  second: DemoWorkspace;
}

export const DEMO_LOGIN = { email: "demo@example.com", password: "demo-demo-demo" } as const;

// --- Dates ("YYYY-MM-DD", UTC calendar arithmetic) ------------------------------------------

const parse = (date: string) => new Date(`${date}T00:00:00Z`);
const format = (date: Date) => date.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return format(d);
}

const HOME = "Home";
const CLOUD = "Example Cloud";

/** Documentation MAC addresses (RFC 7042); `02:…` ones count as randomized. */
const mac = (last: string) => `00:00:5e:00:53:${last}`;
const PHONE_MAC = "02:00:5e:00:53:50";

const ping = (device: string, host: string): DemoCheck => ({
  device,
  config: { type: "ping", host },
  outcome: "ok",
  message: "",
});

const web = (service: string, url: string): DemoCheck => ({
  service,
  config: { type: "http", url, expectedStatus: null, text: "", ignoreCertificate: false },
  outcome: "ok",
  message: "",
});

function home(today: string): DemoWorkspace {
  const ago = (days: number) => addDays(today, -days);
  const lan = (address: string, method: AddressMethod = "static"): [string, AddressMethod] => [
    address,
    method,
  ];
  return {
    name: HOME,
    locations: [CLOUD],
    networks: [
      { name: "LAN", kind: "lan", ranges: ["192.0.2.0/24", "2001:db8:1::/64"] },
      { name: "VPN", kind: "vpn", ranges: ["198.51.100.0/24"] },
      {
        name: "Lab overlay",
        kind: "vpn",
        // Big enough for a shortened address map.
        ranges: ["198.18.0.0/16"],
        dhcpRanges: ["198.18.8.0-198.18.11.255"],
      },
      { name: "Cloud network", kind: "provider", ranges: ["203.0.113.0/24"] },
    ],
    hardware: [
      {
        key: "router",
        category: "Router",
        manufacturer: "Example Networks",
        model: "Box 7",
        serialNumber: "EX7-004211",
        purchaseDate: ago(400),
        priceMinor: 23900,
        currency: "EUR",
        seller: "shop.example.com",
        warrantyEnd: addDays(today, 330),
        location: HOME,
      },
      {
        key: "switch",
        category: "Switch",
        manufacturer: "Example Networks",
        model: "S8",
        purchaseDate: ago(900),
        priceMinor: 4999,
        currency: "EUR",
        warrantyEnd: ago(170),
        location: HOME,
      },
      {
        key: "nas",
        category: "Server",
        manufacturer: "Example Systems",
        model: "Cube 4",
        purchaseDate: ago(200),
        priceMinor: 54900,
        currency: "EUR",
        warrantyEnd: addDays(today, 530),
        location: HOME,
      },
      {
        key: "cable",
        category: "Cable",
        model: "Cat 6, 2 m",
        purchaseDate: ago(200),
        priceMinor: 2490,
        currency: "EUR",
        quantity: 10,
        location: HOME,
      },
      {
        key: "disk",
        category: "Disk",
        manufacturer: "Example Storage",
        model: "8 TB",
        purchaseDate: ago(60),
        priceMinor: 17900,
        currency: "EUR",
        warrantyEnd: addDays(today, 1035),
        location: HOME,
        condition: "spare",
      },
    ],
    devices: [
      {
        name: "router",
        form: "physical",
        roles: ["router", "internet_gateway", "switch", "access_point"],
        location: HOME,
        hardware: "router",
        interfaces: [
          {
            network: "LAN",
            mac: mac("01"),
            hostname: "router.example.com",
            gateway: true,
            addresses: [lan("192.0.2.1"), lan("2001:db8:1::1")],
          },
          { network: "Internet", addresses: [lan("203.0.113.250", "dhcp")] },
        ],
      },
      {
        name: "office-switch",
        form: "physical",
        roles: ["switch"],
        location: HOME,
        hardware: "switch",
        interfaces: [{ network: "LAN", mac: mac("02"), addresses: [lan("192.0.2.2")] }],
      },
      {
        name: "mesh",
        form: "physical",
        roles: ["access_point"],
        location: HOME,
        interfaces: [{ network: "LAN", mac: mac("03"), addresses: [lan("192.0.2.3")] }],
      },
      {
        name: "tv-switch",
        form: "physical",
        roles: ["switch"],
        location: HOME,
        interfaces: [],
      },
      {
        name: "wallbox",
        form: "physical",
        roles: ["appliance"],
        location: HOME,
        interfaces: [{ network: "LAN", mac: mac("35"), addresses: [lan("192.0.2.35")] }],
      },
      {
        name: "3d-printer",
        form: "physical",
        roles: ["appliance"],
        location: HOME,
        interfaces: [{ network: "LAN", mac: mac("36"), addresses: [lan("192.0.2.36")] }],
      },
      {
        name: "console",
        form: "physical",
        roles: ["client"],
        location: HOME,
        interfaces: [{ network: "LAN", mac: mac("22"), addresses: [lan("192.0.2.22", "dhcp")] }],
      },
      {
        name: "nas",
        form: "physical",
        roles: ["server", "storage"],
        location: HOME,
        hardware: "nas",
        interfaces: [
          {
            network: "LAN",
            name: "eth0",
            mac: mac("05"),
            hostname: "nas.example.com",
            addresses: [lan("192.0.2.5")],
          },
        ],
      },
      {
        name: "pve1",
        form: "physical",
        roles: ["server"],
        location: HOME,
        notes: "Under the desk. Wake-on-LAN is enabled.",
        interfaces: [
          { network: "LAN", name: "vmbr0", mac: mac("08"), addresses: [lan("192.0.2.8")] },
          { network: "Lab overlay", name: "overlay0", addresses: [lan("198.18.0.8")] },
        ],
      },
      {
        name: "pve2",
        form: "physical",
        roles: ["server"],
        location: HOME,
        interfaces: [
          { network: "LAN", name: "vmbr0", mac: mac("09"), addresses: [lan("192.0.2.9")] },
          { network: "Lab overlay", name: "overlay0", addresses: [lan("198.18.0.9")] },
        ],
      },
      {
        name: "apphost",
        form: "virtual",
        roles: ["server"],
        location: HOME,
        cluster: "lab",
        currentNode: "pve1",
        interfaces: [
          {
            network: "LAN",
            name: "eth0",
            mac: mac("10"),
            hostname: "apphost.example.com",
            addresses: [lan("192.0.2.10"), lan("2001:db8:1::10")],
          },
          { network: "VPN", name: "tailscale0", addresses: [lan("198.51.100.10")] },
        ],
      },
      {
        name: "media",
        form: "virtual",
        roles: ["server"],
        location: HOME,
        cluster: "lab",
        currentNode: "pve2",
        interfaces: [{ network: "LAN", mac: mac("11"), addresses: [lan("192.0.2.11")] }],
      },
      {
        name: "laptop",
        form: "physical",
        roles: ["client"],
        location: HOME,
        interfaces: [
          {
            network: "LAN",
            wifi: "Example Home",
            mac: mac("21"),
            addresses: [lan("192.0.2.21", "dhcp")],
          },
          { network: "VPN", addresses: [lan("198.51.100.21")] },
          { network: "Lab overlay", addresses: [lan("198.18.8.21", "dhcp")] },
        ],
      },
      {
        name: "phone",
        form: "physical",
        roles: ["client"],
        location: HOME,
        interfaces: [
          {
            network: "LAN",
            wifi: "Example Home",
            mac: PHONE_MAC,
            hostname: "phone.local",
            addresses: [lan("192.0.2.50", "dhcp")],
          },
        ],
      },
      {
        name: "web1",
        form: "hosted",
        roles: ["server"],
        location: CLOUD,
        interfaces: [
          {
            network: "Cloud network",
            hostname: "web1.example.org",
            addresses: [lan("203.0.113.20")],
          },
          { network: "VPN", addresses: [lan("198.51.100.20")] },
          { network: "Lab overlay", addresses: [lan("198.18.64.20")] },
        ],
      },
    ],
    connectionPoints: [
      { name: "Fibre line", kind: "provider_line", location: HOME },
      { name: "Living room socket", kind: "wall_socket", location: HOME },
    ],
    wifis: [{ ssid: "Example Home", network: "LAN", accessPoints: ["router", "mesh"] }],
    connections: [
      { a: "router", b: "Fibre line", cableType: "Fibre", color: "yellow" },
      { a: "office-switch", b: "router", cableType: "Cat 6", lengthCm: 1500 },
      { a: "nas", b: "office-switch", cableType: "Cat 6", lengthCm: 200, hardware: "cable" },
      { a: "pve1", b: "office-switch", cableType: "Cat 6", lengthCm: 200, hardware: "cable" },
      { a: "pve2", b: "office-switch", cableType: "Cat 6", lengthCm: 200, hardware: "cable" },
      { a: "Living room socket", b: "office-switch", cableType: "Cat 7", lengthCm: 1800 },
      { a: "tv-switch", b: "Living room socket", cableType: "Cat 6", lengthCm: 100 },
      { a: "console", b: "tv-switch", cableType: "Cat 6", lengthCm: 200, color: "blue" },
      { a: "mesh", b: "router", kind: "wireless" },
    ],
    clusters: [{ name: "lab", nodes: ["pve1", "pve2"] }],
    services: [
      { name: "Docker", host: "apphost" },
      {
        name: "Portainer",
        parent: "Docker",
        urls: ["https://portainer.example.com"],
      },
      {
        name: "Photos",
        parent: "Docker",
        managedBy: "Portainer",
        urls: ["https://photos.example.com"],
      },
      { name: "Wiki", parent: "Docker", urls: ["https://wiki.example.com"] },
      { name: "File share", host: "nas" },
      { name: "Website", host: "web1", urls: ["https://www.example.org"] },
      { name: "Media server", host: "media", urls: ["http://192.0.2.11:8096"] },
    ],
    storages: [
      {
        name: "media",
        kind: "share",
        device: "nas",
        capacity: 8192,
        usedBy: ["Media server", "File share"],
      },
      { name: "photos", kind: "share", device: "nas", capacity: 2048, usedBy: ["Photos"] },
      { name: "lab-pool", kind: "volume", cluster: "lab", capacity: 1024 },
      { name: "USB backup disk", kind: "disk", device: "nas", capacity: 4096 },
      { name: "web-data", kind: "volume", usedBy: ["Website"] },
      { name: "backups", kind: "storage_box", location: CLOUD, usedBy: ["Photos", "Wiki"] },
      { name: "offsite-archive", kind: "bucket", location: CLOUD, usedBy: ["Wiki"] },
    ],
    checks: [
      ping("router", "192.0.2.1"),
      ping("office-switch", "192.0.2.2"),
      ping("nas", "192.0.2.5"),
      ping("pve1", "192.0.2.8"),
      ping("pve2", "192.0.2.9"),
      ping("wallbox", "192.0.2.35"),
      ping("3d-printer", "192.0.2.36"),
      ping("apphost", "192.0.2.10"),
      {
        device: "media",
        config: { type: "ping", host: "192.0.2.11" },
        outcome: "failed",
        message: "no answer",
      },
      web("Portainer", "https://portainer.example.com"),
      web("Photos", "https://photos.example.com"),
      web("Wiki", "https://wiki.example.com"),
      {
        service: "File share",
        config: { type: "tcp", host: "192.0.2.5", port: 445 },
        outcome: "ok",
        message: "",
      },
      {
        ...web("Website", "https://www.example.org"),
        outcome: "warning",
        message: "certificate expires in 9 days",
      },
    ],
  };
}

const found = (ip: string, mac: string, hostname: string | null = null): FoundHost => ({
  ip,
  mac,
  hostname,
});

const SOURCES: DemoSource[] = [
  {
    kind: "proxmox",
    name: "Lab",
    url: "https://pve.example.com:8006",
    username: "ratatosk@pve!read",
    secret: "demo-token",
  },
  {
    kind: "adguard",
    name: "AdGuard",
    url: "http://adguard.example.com",
    username: "admin",
    secret: "demo-password",
  },
  { kind: "hetzner", name: "Cloud", secret: "demo-token" },
  { kind: "healthchecks", name: "Jobs", url: "https://checks.example.org", secret: "demo-key" },
  { kind: "tailscale", name: "Tailnet", username: "demo-client", secret: "demo-secret" },
];

const guest = (
  vmid: number,
  name: string,
  type: "qemu" | "lxc",
  node: string,
  last: string,
  host: number,
  usage: { cpu: number; memory: number; disk: number },
  status: "running" | "stopped" = "running",
) => ({
  vmid,
  name,
  type,
  node,
  status,
  mac: mac(last),
  address: `192.0.2.${host}`,
  ...usage,
});

const lease = (last: string, host: number, hostname: string, fixed = false) => ({
  mac: mac(last),
  ip: `192.0.2.${host}`,
  hostname,
  static: fixed,
});

function infrastructure(): FakeInfrastructure {
  return {
    healthchecks: [
      // Named like services, so the demo seed assigns them as suggested.
      { name: "Photos", status: "up" },
      { name: "Wiki", status: "grace" },
      { name: "offsite copy", status: "up" },
    ],
    tailscale: [
      {
        id: "n10",
        name: "apphost",
        addresses: ["198.51.100.10"],
        endpoints: ["192.0.2.10", "172.17.0.1"],
      },
      // Named differently there: recognized by its address in the LAN.
      { id: "n05", name: "storage", addresses: ["198.51.100.5"], endpoints: ["192.0.2.5"] },
      { id: "n21", name: "laptop", addresses: ["198.51.100.21"], endpoints: ["192.0.2.21"] },
      { id: "n20", name: "web1", addresses: ["198.51.100.20"], endpoints: ["203.0.113.200"] },
      { id: "n60", name: "tablet", addresses: ["198.51.100.60"], endpoints: ["192.0.2.60"] },
    ],
    permissions: ["Sys.Audit", "VM.Audit", "VM.GuestAgent.Audit", "Datastore.Audit"],
    cluster: "lab",
    nodes: [
      { name: "pve1", ip: "192.0.2.8", ipv6: "2001:db8:1::8", online: true },
      { name: "pve2", ip: "192.0.2.9", online: true },
    ],
    guests: [
      guest(101, "apphost", "qemu", "pve1", "10", 10, { cpu: 23, memory: 71, disk: 62 }),
      {
        ...guest(102, "media", "qemu", "pve2", "11", 11, { cpu: 4, memory: 38, disk: 86 }),
        ipv6: "2001:db8:1:0:200:5eff:fe00:5311",
      },
      guest(103, "dns", "lxc", "pve1", "12", 12, { cpu: 1, memory: 22, disk: 18 }),
      guest(
        104,
        "windows-test",
        "qemu",
        "pve2",
        "13",
        13,
        { cpu: 0, memory: 0, disk: 0 },
        "stopped",
      ),
    ],
    dhcpRange: { start: "192.0.2.20", end: "192.0.2.199" },
    leases: [
      lease("03", 3, "mesh", true),
      lease("05", 5, "nas", true),
      lease("22", 22, "console", true),
      lease("21", 21, "laptop"),
      { ...lease("21", 50, "phone"), mac: PHONE_MAC },
      lease("61", 61, "doorbell"),
    ],
    hetzner: {
      networks: [{ id: 1, name: "Cloud network", range: "203.0.113.0/24" }],
      servers: [
        {
          id: 11,
          name: "web1",
          status: "running",
          publicIp: "203.0.113.200",
          publicIpv6: "2001:db8:2::/64",
          privateNets: [{ network: 1, ip: "203.0.113.20", mac: mac("71") }],
          cores: 2,
          cpu: 18,
          in: 240_000,
          out: 1_300_000,
        },
      ],
      volumes: [{ id: 21, name: "web-data", server: 11, sizeGb: 40 }],
      storageBoxes: [{ id: 31, name: "backups", size: 1024 ** 4, used: 0.86 * 1024 ** 4 }],
    },
  };
}

/** The whole data set for `today`. */
const CHANNELS: DemoChannel[] = [
  {
    kind: "ntfy",
    name: "Phone",
    enabled: true,
    timeZone: "Europe/Vienna",
    rules: DEFAULT_RULES,
    settings: { url: "https://ntfy.example.com", topic: "home-alerts" },
  },
];

export interface DemoChannel {
  kind: ChannelKind;
  name: string;
  enabled: boolean;
  timeZone: string;
  rules: ChannelRules;
  settings: Record<string, string>;
}

export function demoDataset({ today }: { today: string }): DemoDataset {
  return {
    owner: { name: "Alex", ...DEMO_LOGIN },
    partner: { name: "Sam", email: "sam@example.com", password: DEMO_LOGIN.password },
    invitation: { email: "robin@example.com", role: "viewer" },
    main: home(today),
    infrastructure: infrastructure(),
    sources: SOURCES,
    channels: CHANNELS,
    domains: [
      { name: "photos.example.com", expects: { service: "Photos" }, resolver: "192.0.2.12" },
      { name: "www.example.org", expects: { service: "Website" } },
      { name: "nas.example.com", expects: { device: "nas" }, resolver: "192.0.2.12" },
      { name: "vpn.example.com", expects: { addresses: ["198.51.100.20"] } },
      { name: "files.example.org", expects: { cname: "www.example.org" } },
    ],
    dns: {
      "photos.example.com": { addresses: ["192.0.2.10"], cnames: [] },
      "www.example.org": { addresses: ["203.0.113.200", "2001:db8:2::1"], cnames: [] },
      "nas.example.com": { addresses: ["192.0.2.5"], cnames: [] },
      // Left behind after a change of address.
      "vpn.example.com": { addresses: ["198.51.100.99"], cnames: [] },
      "files.example.org": { addresses: ["203.0.113.200"], cnames: ["www.example.org"] },
    },
    second: {
      name: "Club",
      locations: [],
      networks: [],
      hardware: [],
      devices: [],
      connectionPoints: [],
      wifis: [],
      connections: [],
      clusters: [],
      services: [],
      storages: [],
      checks: [],
    },
    probe: {
      name: "apphost",
      interfaces: [
        {
          name: "eth0",
          mac: mac("10"),
          addresses: ["192.0.2.10/24", "2001:db8:1::10/64"],
        },
        { name: "tailscale0", mac: null, addresses: ["198.51.100.10/32"] },
      ],
    },
    scan: {
      hosts: [
        found("192.0.2.1", mac("01"), "router.example.com"),
        found("192.0.2.2", mac("02")),
        found("192.0.2.5", mac("05"), "nas.example.com"),
        found("192.0.2.8", mac("08"), "pve1.example.com"),
        found("192.0.2.10", mac("10"), "apphost.example.com"),
        found("192.0.2.21", mac("21"), "laptop.local"),
        found("192.0.2.30", mac("30"), "printer.local"),
        found("192.0.2.41", mac("41"), "living-room-tv.local"),
        found("192.0.2.50", PHONE_MAC, "phone.local"),
        found("192.0.2.57", "06:00:5e:00:53:57", "tablet.local"),
        found("192.0.2.99", mac("99")),
      ],
      ignored: ["192.0.2.99"],
    },
  };
}

/** What the demo's probe says about a check; nothing for checks added by hand. */
export function demoAnswer(dataset: DemoDataset, config: unknown) {
  const key = (c: CheckConfig) =>
    c.type === "http" ? c.url : c.type === "tcp" ? `${c.host}:${c.port}` : c.host;
  const found = dataset.main.checks.find((c) => key(c.config) === key(config as CheckConfig));
  return found && { outcome: found.outcome, message: found.message };
}
