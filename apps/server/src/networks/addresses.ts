/**
 * What sources and scans say about the addresses of networks, for the address map. Computed on
 * reading like all that is delivered: nothing of it is stored with the network.
 */
import {
  formatIp,
  inRanges,
  parseAddressSpan,
  type SeenAddress,
  spanInRanges,
} from "@ratatosk/core";
import type { discoveredHosts } from "../db/schema.ts";
import { knownDevice } from "../discovery/routes.ts";
import { type Addressing, networkFor, shownAddresses } from "../sources/interfaces.ts";

type Networks = Addressing["networks"];

/**
 * The DHCP ranges of a network. What a source says replaces what was entered (ADR 0117): a range
 * changed in the DHCP server must not live on here.
 */
export function dhcpOf(
  network: Networks[number] & { dhcpRanges: readonly string[] },
  networks: Networks,
  sources: readonly { name: string; dhcpRanges: readonly string[] }[],
): { range: string; source: string | null }[] {
  const delivered = sources.flatMap((source) =>
    source.dhcpRanges.flatMap((range) => {
      const span = parseAddressSpan(range);
      if (!span || !spanInRanges(span, network.ranges)) return [];
      const start = formatIp({ family: span.family, value: span.start });
      return networkFor(networks, start)?.id === network.id ? [{ range, source: source.name }] : [];
    }),
  );
  if (delivered.length > 0) return delivered;
  return network.dhcpRanges.map((range) => ({ range, source: null }));
}

/**
 * Per network, the addresses sources and scans know: every lease, the addresses of machines nobody
 * has documented, and hosts a scan found that aren't a device yet. Each address once, by who knows
 * best.
 */
export function seenAddresses(
  addressing: Addressing,
  hosts: readonly (typeof discoveredHosts.$inferSelect)[],
): Map<string, SeenAddress[]> {
  const { interfaces, networks, objects } = addressing;
  const byNetwork = new Map<string, Map<string, SeenAddress>>();
  const add = (entry: SeenAddress) => {
    // Where the same range is used twice, the network in which its MAC address is documented.
    const covering = networks.filter((n) => inRanges(entry.address, n.ranges));
    const own = interfaces.filter((e) => e.mac !== null && e.mac === entry.mac);
    const network =
      covering.find((n) => own.some((e) => e.networkId === n.id)) ??
      networkFor(covering, entry.address);
    if (!network) return;
    const known = byNetwork.get(network.id) ?? new Map<string, SeenAddress>();
    byNetwork.set(network.id, known);
    const before = known.get(entry.address);
    if (!before) known.set(entry.address, entry);
    else if (!before.name && before.mac === entry.mac) before.name = entry.name;
  };

  const current = objects.filter((object) => !object.goneAt);
  for (const { data, source } of current) {
    if (!data.lease) continue;
    const { address, mac, hostname } = data.lease;
    const lease = data.lease.static ? ("static" as const) : ("dynamic" as const);
    add({ address, mac, name: hostname, source: source.name, lease, seenAt: null });
  }
  for (const object of current) {
    if (object.deviceId || object.clusterId) continue;
    for (const { mac, addresses } of object.data.nics ?? []) {
      if (mac && interfaces.some((e) => e.mac === mac)) continue;
      for (const address of addresses) {
        const { name, source } = object;
        add({ address, mac, name, source: source.name, lease: null, seenAt: null });
      }
    }
  }
  const all = interfaces.map((e) => ({ ...e, addresses: shownAddresses(e, addressing) }));
  for (const host of hosts) {
    if (knownDevice(host, all)) continue;
    for (const address of host.addresses) {
      add({
        address,
        mac: host.mac,
        name: host.hostname,
        source: null,
        lease: null,
        seenAt: host.lastSeenAt.toISOString(),
      });
    }
  }
  return new Map([...byNetwork].map(([id, seen]) => [id, [...seen.values()]]));
}
