/** Names shown for values the API returns as identifiers. */
export const ROLE_LABELS = { owner: "Owner", editor: "Editor", viewer: "Viewer" } as const;

export const ROLE_HINTS = {
  owner: "Everything, including managing members and deleting the workspace",
  editor: "Edit content",
  viewer: "Read only",
} as const;

export const DEVICE_ROLE_LABELS = {
  server: "Server",
  client: "Client",
  appliance: "Appliance",
  router: "Router",
  internet_gateway: "Internet gateway",
  switch: "Switch",
  access_point: "Access point",
  storage: "Storage",
} as const;

export const FORM_LABELS = { physical: "Physical", virtual: "Virtual", hosted: "Hosted" } as const;

export const NETWORK_KIND_LABELS = {
  lan: "LAN",
  provider: "Provider network",
  vpn: "VPN",
  internet: "Internet",
} as const;

export const CONDITION_LABELS = {
  in_use: "In use",
  spare: "Spare",
  broken: "Broken",
  disposed: "Disposed",
} as const;

export const METHOD_LABELS = { static: "Static", dhcp: "DHCP" } as const;

/** The one role an address is shown by on the address map. */
export const MAP_ROLE_LABELS = {
  gateway: "Gateway",
  router: "Router",
  access_point: "Access point",
  switch: "Switch",
  storage: "Storage",
  server: "Server",
  appliance: "Appliance",
  client: "Client",
  unknown: "Unknown",
} as const;

export const ASSIGNMENT_LABELS = {
  static: "Static",
  static_lease: "Static lease",
  dynamic: "Dynamic lease",
} as const;

/** `LABELS` as the data of a Mantine select. */
export const options = <T extends string>(labels: Record<T, string>) =>
  (Object.entries(labels) as [T, string][]).map(([value, label]) => ({ value, label }));

export const STATUS_LABELS = {
  ok: "OK",
  warning: "Warning",
  down: "Down",
  affected: "Affected",
  unknown: "Unknown",
  paused: "Paused",
} as const;

export const CHECK_TYPE_LABELS = { ping: "Ping", tcp: "TCP port", http: "HTTP(S)" } as const;

export const SOURCE_KIND_LABELS = {
  proxmox: "Proxmox VE",
  adguard: "AdGuard Home",
  hetzner: "Hetzner",
  healthchecks: "Healthchecks",
  tailscale: "Tailscale",
} as const;

export const OBJECT_KIND_LABELS = {
  cluster: "Cluster",
  node: "Node",
  vm: "Virtual machine",
  container: "Container",
  lease: "DHCP lease",
  server: "Server",
  volume: "Volume",
  storage_box: "Storage Box",
  healthcheck: "Check",
  tailscale_device: "Tailscale device",
} as const;

const STATE_LABELS = { up: "Running", late: "Late", down: "Stopped", unknown: "Unknown" } as const;

/** A check is up or down; everything else runs or doesn't. */
export const objectStateLabel = (
  kind: keyof typeof OBJECT_KIND_LABELS,
  state: keyof typeof STATE_LABELS,
) =>
  (kind === "healthcheck" ? { up: "Up", down: "Down" }[state as "up" | "down"] : null) ??
  STATE_LABELS[state];

export const METRIC_LABELS = {
  cpu: "CPU",
  memory: "Memory",
  disk: "Disk",
  network_in: "Network in",
  network_out: "Network out",
} as const;

export const STORAGE_KIND_LABELS = {
  disk: "Disk",
  share: "Network share",
  volume: "Volume",
  storage_box: "Storage box",
  bucket: "Bucket",
  other: "Other",
} as const;

export const RANGE_LABELS = { day: "Day", week: "Week", year: "Year" } as const;

export const CONNECTION_KIND_LABELS = { cable: "Cable", wireless: "Wireless link" } as const;

export const POINT_KIND_LABELS = {
  wall_socket: "Wall socket",
  patch_panel: "Patch panel",
  provider_line: "Provider line",
} as const;

export const VIA_LABELS = {
  cable: "Cable",
  wireless: "Wireless link",
  wifi: "Wi-Fi",
  runs_on: "Runs on",
} as const;
