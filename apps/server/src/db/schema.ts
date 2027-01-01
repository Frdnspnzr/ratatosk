/**
 * Database schema. Conventions (see docs/platform.md#conventions):
 * - Everything a user can see belongs to exactly one workspace.
 * - Platform tables (users, auth, workspaces, invitations) come first, domain tables after them.
 */
import {
  CHANNEL_KINDS,
  type ChannelRules,
  type CheckConfig,
  CONNECTION_KINDS,
  CONNECTION_POINT_KINDS,
  DEFAULT_STORAGE_WARN_PERCENT,
  DEVICE_FORMS,
  DEVICE_ROLES,
  type DnsAnswer,
  HARDWARE_CONDITIONS,
  type InterfaceAddress,
  METRICS,
  type Message,
  NETWORK_KINDS,
  type ObjectState,
  type ProbeInterface,
  SOURCE_KINDS,
  SOURCE_OBJECT_KINDS,
  type SourceObjectData,
  STATUSES,
  STORAGE_KINDS,
} from "@ratatosk/core";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid().primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// --- Users & sharing ---------------------------------------------------------

/** `owner` administers the whole installation (system page, updates); there is exactly one. */
export const instanceRole = pgEnum("instance_role", ["owner", "member"]);

/**
 * Matches better-auth's core `user` model (ADR 0007) plus `instanceRole`. The first
 * account created on a fresh installation becomes the instance owner; the partial
 * unique index makes "exactly one owner" race-safe at the database level.
 */
export const users = pgTable(
  "users",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    email: text().notNull().unique(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    instanceRole: instanceRole().notNull().default("member"),
    /** better-auth's two-factor plugin (ADR 0021): true once a TOTP secret was verified. */
    twoFactorEnabled: boolean().notNull().default(false),
    /**
     * Set when the instance owner disabled the account (ADR 0024): no sign-in, no valid session.
     * Reversible; the data stays. `null` = active.
     */
    disabledAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_one_instance_owner")
      .on(t.instanceRole)
      .where(sql`${t.instanceRole} = 'owner'`),
  ],
);

// better-auth's session, account (login methods, incl. the password hash) and verification tables.
export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text().notNull().unique(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ipAddress: text(),
    userAgent: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

/** Login methods of a user (better-auth calls this "account"; ours are money accounts). */
export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The user's id at the provider; for email + password this is the user id itself. */
    accountId: text().notNull(),
    /** `credential` for email + password, later the OIDC provider's id. */
    providerId: text().notNull(),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    /** scrypt hash, never the password. */
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.identifier)],
);

/**
 * TOTP secret and backup codes of a user (better-auth `twoFactor` plugin, ADR 0021). Both are
 * stored encrypted with `APP_SECRET`. A row with `verified = false` is a setup in progress; sign-in
 * only asks for the second factor once the user's `two_factor_enabled` is true.
 */
export const twoFactors = pgTable(
  "two_factors",
  {
    id: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    secret: text().notNull(),
    backupCodes: text().notNull(),
    verified: boolean().notNull().default(true),
    failedVerificationCount: integer().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.userId)],
);

// Session id identifies the issuing login for remote revocation. Recognition survives logout.
export const knownDevices = pgTable(
  "known_devices",
  {
    tokenHash: text().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    failures: integer().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

/**
 * Wrong-password counter per account (ADR 0023), keyed by the lower-cased sign-in email — also
 * for emails without an account, so unknown and known emails behave the same. Not a foreign key
 * for that reason. Rows are removed on a successful sign-in.
 */
export const signInAttempts = pgTable("sign_in_attempts", {
  email: text().primaryKey(),
  failures: integer().notNull().default(0),
  lockedUntil: timestamp({ withTimezone: true }),
  updatedAt: updatedAt(),
});

export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberRole = pgEnum("member_role", ["owner", "editor", "viewer"]);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole().notNull().default("editor"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] })],
);

/** One-time link that lets a person join a workspace (and sign up, once the instance is closed). */
export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    role: memberRole().notNull(),
    /** If set, only this address (case-insensitive) can accept. */
    email: text(),
    /** SHA-256 of the token in the link; the token itself is never stored. */
    tokenHash: text().notNull().unique(),
    createdBy: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    acceptedBy: text().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

// --- Domain ------------------------------------------------------------------
//
// The app's own tables; each one belongs to a workspace (`workspaceId`, cascade).

/** A probe that has reported (ADR 0105). Known by its name: it keeps no state of its own. */
export const probes = pgTable(
  "probes",
  {
    id: id(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text().notNull(),
    version: text().notNull(),
    /** The networks it is in, as of the last report. */
    interfaces: jsonb().$type<ProbeInterface[]>().notNull(),
    /** False for probes of a version that can't scan yet. */
    canScan: boolean().notNull().default(false),
    canCheck: boolean().notNull().default(false),
    /** Start of the current connection, or of the last one. */
    connectedSince: timestamp({ withTimezone: true }).notNull(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.workspaceId, t.name)],
);

const workspaceId = () =>
  uuid()
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" });
const freeText = () => text().notNull().default("");

export const locations = pgTable(
  "locations",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("locations_name").on(t.workspaceId, sql`lower(${t.name})`)],
);

export const hardwareCondition = pgEnum("hardware_condition", HARDWARE_CONDITIONS);

/** Something that was bought (GLOSSARY.md). */
export const hardware = pgTable(
  "hardware",
  {
    id: id(),
    workspaceId: workspaceId(),
    category: text().notNull(),
    manufacturer: freeText(),
    model: freeText(),
    serialNumber: freeText(),
    purchaseDate: date(),
    /** Minor units of `currency`. */
    priceMinor: bigint({ mode: "number" }),
    currency: text(),
    seller: freeText(),
    warrantyEnd: date(),
    // No action (not restrict): deleting a workspace removes both in one statement.
    locationId: uuid().references(() => locations.id),
    condition: hardwareCondition().notNull().default("in_use"),
    quantity: integer().notNull().default(1),
    notes: freeText(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

/** Servers that run virtual devices together (GLOSSARY.md). */
export const clusters = pgTable(
  "clusters",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    notes: freeText(),
    paused: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

export const deviceForm = pgEnum("device_form", DEVICE_FORMS);
export const deviceRole = pgEnum("device_role", DEVICE_ROLES);

export const devices = pgTable(
  "devices",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    form: deviceForm().notNull(),
    roles: deviceRole().array().notNull(),
    locationId: uuid().references(() => locations.id),
    hardwareId: uuid().references(() => hardware.id, { onDelete: "set null" }),
    notes: freeText(),
    /** The cluster this server is a node of. */
    nodeOfId: uuid().references(() => clusters.id, { onDelete: "set null" }),
    /** A virtual device runs on a server or on a cluster, not both. */
    runsOnDeviceId: uuid().references((): AnyPgColumn => devices.id),
    runsOnClusterId: uuid().references(() => clusters.id),
    /** The node of `runsOnClusterId` it is on right now; information only. */
    currentNodeId: uuid().references((): AnyPgColumn => devices.id, { onDelete: "set null" }),
    paused: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

export const networkKind = pgEnum("network_kind", NETWORK_KINDS);

export const networks = pgTable(
  "networks",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    kind: networkKind().notNull(),
    /** CIDR ranges, IPv4 and IPv6. */
    ranges: text().array().notNull(),
    /** What its DHCP server hands out, like `192.0.2.100-192.0.2.199`, unless a source says it. */
    dhcpRanges: text().array().notNull().default(sql`'{}'`),
    vlanId: integer(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.workspaceId),
    uniqueIndex("networks_one_internet").on(t.workspaceId).where(sql`${t.kind} = 'internet'`),
  ],
);

/** A wireless access to a network, named by its SSID (GLOSSARY.md). */
export const wifis = pgTable(
  "wifis",
  {
    id: id(),
    workspaceId: workspaceId(),
    ssid: text().notNull(),
    networkId: uuid()
      .notNull()
      .references(() => networks.id),
    notes: freeText(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

/** The access points that broadcast a Wi-Fi. */
export const wifiAccessPoints = pgTable(
  "wifi_access_points",
  {
    workspaceId: workspaceId(),
    wifiId: uuid()
      .notNull()
      .references(() => wifis.id, { onDelete: "cascade" }),
    deviceId: uuid()
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.wifiId, t.deviceId] }), index().on(t.workspaceId)],
);

/** A device's presence in exactly one network (GLOSSARY.md). */
export const interfaces = pgTable(
  "interfaces",
  {
    id: id(),
    workspaceId: workspaceId(),
    deviceId: uuid()
      .notNull()
      .references(() => devices.id, { onDelete: "cascade" }),
    networkId: uuid()
      .notNull()
      .references(() => networks.id),
    /** The Wi-Fi it joins, one of its network's. */
    wifiId: uuid().references(() => wifis.id),
    name: freeText(),
    mac: text(),
    hostname: freeText(),
    /** The device is the network's gateway through this interface. */
    gateway: boolean().notNull().default(false),
    addresses: jsonb().$type<InterfaceAddress[]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.workspaceId),
    index().on(t.deviceId),
    uniqueIndex("interfaces_one_gateway").on(t.networkId).where(sql`${t.gateway}`),
  ],
);

export const connectionPointKind = pgEnum("connection_point_kind", CONNECTION_POINT_KINDS);

/** A passive end of a connection (GLOSSARY.md). */
export const connectionPoints = pgTable(
  "connection_points",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    kind: connectionPointKind().notNull(),
    locationId: uuid().references(() => locations.id),
    notes: freeText(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

export const connectionKind = pgEnum("connection_kind", CONNECTION_KINDS);

/** A cable or wireless link between two ends, without ports (ADR 0110). */
export const connections = pgTable(
  "connections",
  {
    id: id(),
    workspaceId: workspaceId(),
    kind: connectionKind().notNull(),
    // Each end is a device or a connection point.
    aDeviceId: uuid().references(() => devices.id, { onDelete: "cascade" }),
    aPointId: uuid().references(() => connectionPoints.id),
    bDeviceId: uuid().references(() => devices.id, { onDelete: "cascade" }),
    bPointId: uuid().references(() => connectionPoints.id),
    label: freeText(),
    /** Of a cable: its type ("Cat 6"), length, color and the hardware it is a unit of. */
    cableType: freeText(),
    lengthCm: integer(),
    color: freeText(),
    hardwareId: uuid().references(() => hardware.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.workspaceId),
    check("connections_end_a", sql`num_nonnulls(${t.aDeviceId}, ${t.aPointId}) = 1`),
    check("connections_end_b", sql`num_nonnulls(${t.bDeviceId}, ${t.bPointId}) = 1`),
  ],
);

export const scanStatus = pgEnum("scan_status", ["pending", "running", "done", "failed"]);

export const scans = pgTable(
  "scans",
  {
    id: id(),
    workspaceId: workspaceId(),
    probeId: uuid()
      .notNull()
      .references(() => probes.id, { onDelete: "cascade" }),
    status: scanStatus().notNull().default("pending"),
    ranges: text().array().notNull(),
    error: freeText(),
    createdAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.workspaceId), index().on(t.probeId)],
);

/**
 * What scans have found, one row per thing in the network, kept between scans so that ignoring and
 * assigning last (ADR 0107).
 */
export const discoveredHosts = pgTable(
  "discovered_hosts",
  {
    id: id(),
    workspaceId: workspaceId(),
    /** The latest one; a randomized MAC changes. */
    mac: text().notNull(),
    addresses: text().array().notNull(),
    hostname: freeText(),
    ignored: boolean().notNull().default(false),
    /** The device it was created as or assigned to. */
    deviceId: uuid().references(() => devices.id, { onDelete: "set null" }),
    scanId: uuid().references(() => scans.id, { onDelete: "set null" }),
    firstSeenAt: timestamp({ withTimezone: true }).notNull(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex().on(t.workspaceId, t.mac)],
);

/** Software somebody cares about. It runs in a host or in another service, never both. */
export const services = pgTable(
  "services",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    hostId: uuid().references(() => devices.id),
    parentId: uuid().references((): AnyPgColumn => services.id),
    /** Information only. */
    managedById: uuid().references((): AnyPgColumn => services.id, { onDelete: "set null" }),
    urls: text().array().notNull(),
    notes: freeText(),
    paused: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

export const status = pgEnum("status", STATUSES);

export const storageKind = pgEnum("storage_kind", STORAGE_KINDS);

/** A place that holds data (GLOSSARY.md). Attached to a device or cluster, or standing alone. */
export const storages = pgTable(
  "storages",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    kind: storageKind().notNull(),
    // No action: a device or cluster that carries storage can't be deleted.
    deviceId: uuid().references(() => devices.id),
    clusterId: uuid().references(() => clusters.id),
    /** Where it is when it stands alone. */
    locationId: uuid().references(() => locations.id),
    hardwareId: uuid().references(() => hardware.id, { onDelete: "set null" }),
    capacityBytes: bigint({ mode: "number" }),
    warnAtPercent: integer().default(DEFAULT_STORAGE_WARN_PERCENT),
    /** The warning limit of a storage without a capacity. */
    warnAtBytes: bigint({ mode: "number" }),
    notes: freeText(),
    paused: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

/** Which services use which storage. */
export const serviceStorages = pgTable(
  "service_storages",
  {
    workspaceId: workspaceId(),
    serviceId: uuid()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    storageId: uuid()
      .notNull()
      .references(() => storages.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.serviceId, t.storageId] }), index().on(t.workspaceId)],
);

/** A question asked regularly about one device, service or storage (ADR 0108). */
export const checks = pgTable(
  "checks",
  {
    id: id(),
    workspaceId: workspaceId(),
    deviceId: uuid().references(() => devices.id, { onDelete: "cascade" }),
    serviceId: uuid().references(() => services.id, { onDelete: "cascade" }),
    storageId: uuid().references(() => storages.id, { onDelete: "cascade" }),
    /** Null: the workspace's first probe that can. */
    probeId: uuid().references(() => probes.id, { onDelete: "set null" }),
    config: jsonb().$type<CheckConfig>().notNull(),
    intervalSeconds: integer().notNull(),
    /** As judged (`judgeResult`); only `ok`, `warning`, `down` and `unknown`. */
    state: status(),
    failures: integer().notNull().default(0),
    message: freeText(),
    lastCheckedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

/** A DNS name and where it should point (GLOSSARY.md, ADR 0113): exactly one expectation. */
export const domains = pgTable(
  "domains",
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text().notNull(),
    // No action: what a domain expects can't be deleted from under it.
    serviceId: uuid().references(() => services.id),
    deviceId: uuid().references(() => devices.id),
    /** Fixed addresses; empty if the expectation is something else. */
    addresses: text().array().notNull().default(sql`'{}'`),
    cname: freeText(),
    /** The resolver to ask; null: a public one. */
    resolver: text(),
    notes: freeText(),
    paused: boolean().notNull().default(false),
    /** What the last lookup found; it is judged on reading. */
    found: jsonb().$type<DnsAnswer>(),
    error: freeText(),
    lookedUpAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.workspaceId),
    // The same name may be watched once per resolver (split DNS).
    uniqueIndex("domains_name").on(t.workspaceId, t.name, sql`coalesce(${t.resolver}, '')`),
    check(
      "domains_one_expectation",
      sql`num_nonnulls(${t.serviceId}, ${t.deviceId}) + (cardinality(${t.addresses}) > 0)::int + (${t.cname} <> '')::int = 1`,
    ),
  ],
);

/** Where a workspace's owner wants to hear that Ratatosk is alive. */
export const heartbeats = pgTable("heartbeats", {
  workspaceId: uuid()
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  url: text().notNull(),
  lastPingAt: timestamp({ withTimezone: true }),
  /** Why the last attempt didn't ping; empty after a successful one. */
  error: freeText(),
});

/** The status each thing had when it was last computed, to tell changes. */
export const thingStatuses = pgTable("thing_statuses", {
  thingId: uuid().primaryKey(),
  workspaceId: workspaceId(),
  status: status(),
  /** Since when it has had it. */
  since: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Every change of status, kept forever. The thing may be gone, so its name is copied. */
export const statusEvents = pgTable(
  "status_events",
  {
    id: id(),
    workspaceId: workspaceId(),
    thingId: uuid().notNull(),
    thingName: text().notNull(),
    from: status(),
    to: status(),
    at: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.workspaceId, t.at)],
);

export const sourceKind = pgEnum("source_kind", SOURCE_KINDS);

/** A configured integration (GLOSSARY.md): where to read and with which credential. */
export const sources = pgTable(
  "sources",
  {
    id: id(),
    workspaceId: workspaceId(),
    kind: sourceKind().notNull(),
    name: text().notNull(),
    url: text().notNull(),
    /** Proxmox: the token id. AdGuard Home: the user name. Tailscale: the client id. Else empty. */
    username: text().notNull(),
    /** Token secret or password, sealed with `SecretBox`. Never sent to a browser. */
    secret: text().notNull(),
    /** SHA-256 of the certificate to accept; null: it has to be valid. */
    fingerprint: text(),
    /** What the DHCP server it reads hands out, as of the last successful read (ADR 0117). */
    dhcpRanges: text().array().notNull().default(sql`'{}'`),
    /** What the last successful read pointed out. */
    warnings: text().array().notNull().default(sql`'{}'`),
    /** Why the last read failed; empty after a successful one. */
    error: freeText(),
    lastSuccessAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

export const sourceObjectKind = pgEnum("source_object_kind", SOURCE_OBJECT_KINDS);

/** What a source has found. Kept when it disappears there (`goneAt`). */
export const sourceObjects = pgTable(
  "source_objects",
  {
    id: id(),
    workspaceId: workspaceId(),
    sourceId: uuid()
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    externalId: text().notNull(),
    kind: sourceObjectKind().notNull(),
    name: text().notNull(),
    state: text().$type<ObjectState>(),
    data: jsonb().$type<SourceObjectData>().notNull(),
    /** What it is assigned to. Leases aren't assigned: their MAC address says whose they are. */
    deviceId: uuid().references(() => devices.id, { onDelete: "set null" }),
    clusterId: uuid().references(() => clusters.id, { onDelete: "set null" }),
    storageId: uuid().references(() => storages.id, { onDelete: "set null" }),
    /** Healthchecks checks: the service they are about; several can share one. */
    serviceId: uuid().references(() => services.id, { onDelete: "set null" }),
    ignored: boolean().notNull().default(false),
    goneAt: timestamp({ withTimezone: true }),
    firstSeenAt: timestamp({ withTimezone: true }).notNull(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex().on(t.sourceId, t.externalId),
    index().on(t.workspaceId),
    index().on(t.deviceId),
  ],
);

export const metric = pgEnum("metric", METRICS);

const metricOwner = () => ({
  workspaceId: workspaceId(),
  deviceId: uuid()
    .notNull()
    .references(() => devices.id, { onDelete: "cascade" }),
  metric: metric().notNull(),
});

/** What the user chose about one metric of a device; without a row, the defaults apply. */
export const metricSettings = pgTable(
  "metric_settings",
  {
    ...metricOwner(),
    sourceObjectId: uuid().references(() => sourceObjects.id, { onDelete: "set null" }),
    /** Percent; null: don't judge. */
    warnAt: integer(),
    downAt: integer(),
  },
  (t) => [primaryKey({ columns: [t.deviceId, t.metric] })],
);

/** Measured values, kept for 7 days. */
export const metricSamples = pgTable(
  "metric_samples",
  {
    ...metricOwner(),
    at: timestamp({ withTimezone: true }).notNull(),
    value: real().notNull(),
  },
  (t) => [primaryKey({ columns: [t.deviceId, t.metric, t.at] }), index().on(t.at)],
);

/** The same per hour, kept for a year. */
export const metricHours = pgTable(
  "metric_hours",
  {
    ...metricOwner(),
    at: timestamp({ withTimezone: true }).notNull(),
    min: real().notNull(),
    avg: real().notNull(),
    max: real().notNull(),
    samples: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.deviceId, t.metric, t.at] }), index().on(t.at)],
);

export const channelKind = pgEnum("channel_kind", CHANNEL_KINDS);

/** Where notifications go, with its own rules (GLOSSARY.md, ADR 0116). */
export const notificationChannels = pgTable(
  "notification_channels",
  {
    id: id(),
    workspaceId: workspaceId(),
    kind: channelKind().notNull(),
    name: text().notNull(),
    enabled: boolean().notNull(),
    timeZone: text().notNull(),
    rules: jsonb().$type<ChannelRules>().notNull(),
    /** What the kind needs, without the credential; its module validates it. */
    settings: jsonb().$type<Record<string, unknown>>().notNull(),
    /** The credential, sealed with `SecretBox`; empty without one. Never sent to a browser. */
    secret: freeText(),
    lastSuccessAt: timestamp({ withTimezone: true }),
    lastErrorAt: timestamp({ withTimezone: true }),
    lastError: freeText(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.workspaceId)],
);

/** What a channel has reported and what hasn't ended. The thing may be gone. */
export const notificationProblems = pgTable(
  "notification_problems",
  {
    workspaceId: workspaceId(),
    channelId: uuid()
      .notNull()
      .references(() => notificationChannels.id, { onDelete: "cascade" }),
    thingId: uuid().notNull(),
    status: status().notNull(),
    since: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.channelId, t.thingId] }), index().on(t.workspaceId)],
);

/** Messages waiting to be sent, oldest first. */
export const notificationMessages = pgTable(
  "notification_messages",
  {
    id: id(),
    workspaceId: workspaceId(),
    channelId: uuid()
      .notNull()
      .references(() => notificationChannels.id, { onDelete: "cascade" }),
    message: jsonb().$type<Message>().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [index().on(t.channelId, t.createdAt), index().on(t.workspaceId)],
);
