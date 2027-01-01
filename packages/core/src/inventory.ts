/** The inventory's vocabulary (GLOSSARY.md). Values as stored and sent by the API. */

export const DEVICE_FORMS = ["physical", "virtual", "hosted"] as const;
export type DeviceForm = (typeof DEVICE_FORMS)[number];

export const DEVICE_ROLES = [
  "server",
  "client",
  "appliance",
  "router",
  "internet_gateway",
  "switch",
  "access_point",
  "storage",
] as const;
export type DeviceRole = (typeof DEVICE_ROLES)[number];

/** Roles with which a device can be the gateway of a network. */
export const GATEWAY_ROLES: readonly DeviceRole[] = ["router", "internet_gateway"];

export const canBeGateway = (roles: readonly DeviceRole[]) =>
  roles.some((role) => GATEWAY_ROLES.includes(role));

/** `internet` is built in: every workspace has exactly one, nobody creates or deletes it. */
export const NETWORK_KINDS = ["lan", "provider", "vpn", "internet"] as const;
export type NetworkKind = (typeof NETWORK_KINDS)[number];

export const HARDWARE_CONDITIONS = ["in_use", "spare", "broken", "disposed"] as const;
export type HardwareCondition = (typeof HARDWARE_CONDITIONS)[number];

export const ADDRESS_METHODS = ["static", "dhcp"] as const;
export type AddressMethod = (typeof ADDRESS_METHODS)[number];

export interface InterfaceAddress {
  /** One address, or a whole IPv6 range like `2001:db8:1::/64` (ADR 0114). */
  address: string;
  method: AddressMethod;
}

/** An address as shown: entered by someone, delivered by a source, or both. */
export interface ShownAddress {
  address: string;
  /** Null: the source doesn't say. */
  method: AddressMethod | null;
  /** The source that delivers it. */
  source?: string;
  /** Only the source says so: it can't be changed here. */
  delivered?: boolean;
  /** The source no longer has it. */
  gone?: boolean;
}

/** Created for every new workspace. */
export const DEFAULT_LOCATION_NAME = "Home";
export const INTERNET_NETWORK_NAME = "Internet";
