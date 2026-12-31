/** Where each domain should point right now, from what is documented (ADR 0113). */
import type { ExpectedTarget, NetworkKind } from "@ratatosk/core";
import type { domains } from "../db/schema.ts";
import { type SourceObject, shownAddresses } from "../sources/objects.ts";

export interface Documented {
  devices: readonly { id: string; name: string }[];
  services: readonly {
    id: string;
    name: string;
    hostId: string | null;
    parentId: string | null;
  }[];
  interfaces: readonly {
    deviceId: string;
    networkId: string;
    mac: string | null;
    addresses: readonly { address: string; method: "static" | "dhcp" }[];
  }[];
  networks: readonly { id: string; kind: NetworkKind; ranges: readonly string[] }[];
  objects: readonly SourceObject[];
}

/** The device a service runs on, however deeply it is nested. */
function hostOf(services: Documented["services"], id: string): string | null {
  const seen = new Set<string>();
  let service = services.find((s) => s.id === id);
  while (service && !seen.has(service.id)) {
    seen.add(service.id);
    if (service.hostId) return service.hostId;
    const { parentId } = service;
    service = services.find((s) => s.id === parentId);
  }
  return null;
}

export function expectedTarget(
  domain: Pick<typeof domains.$inferSelect, "serviceId" | "deviceId" | "addresses" | "cname">,
  { devices, services, interfaces, networks, objects }: Documented,
): ExpectedTarget {
  if (domain.cname) return { cname: domain.cname };
  if (domain.addresses.length > 0) return { addresses: domain.addresses };
  const deviceId = domain.serviceId ? hostOf(services, domain.serviceId) : domain.deviceId;
  const device = devices.find((d) => d.id === deviceId);
  if (!device) return { missing: "It is not known where the service runs." };
  const addresses = interfaces
    .filter((entry) => entry.deviceId === device.id)
    .flatMap((entry) =>
      shownAddresses(
        entry,
        networks.find((n) => n.id === entry.networkId),
        objects,
      ),
    )
    .flatMap((a) => (a.gone ? [] : a.address));
  return addresses.length > 0
    ? { addresses: [...new Set(addresses)], device: device.name }
    : { missing: `${device.name} has no address.` };
}
