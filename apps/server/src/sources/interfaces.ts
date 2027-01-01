/**
 * What sources say about interfaces (ADR 0115): an object's network cards are interfaces of the
 * device it is assigned to. The rows are created here; their addresses are computed on reading.
 */
import {
  compareAddresses,
  type InterfaceAddress,
  inRanges,
  isIpv6,
  type NetworkKind,
  type ShownAddress,
  type SourceNic,
} from "@ratatosk/core";
import { eq } from "drizzle-orm";
import { interfaces, networks } from "../db/schema.ts";
import type { Tx } from "../workspaces/create.ts";
import { assignedTo, loadObjects, type SourceObject } from "./objects.ts";

interface DocumentedInterface {
  id: string;
  deviceId: string;
  networkId: string;
  mac: string | null;
  addresses: readonly InterfaceAddress[];
}
interface DocumentedNetwork {
  id: string;
  kind: NetworkKind;
  ranges: readonly string[];
}
export interface Addressing {
  interfaces: readonly DocumentedInterface[];
  networks: readonly DocumentedNetwork[];
  objects: readonly SourceObject[];
}

export async function loadAddressing(tx: Tx, workspaceId: string) {
  return {
    interfaces: await tx.select().from(interfaces).where(eq(interfaces.workspaceId, workspaceId)),
    networks: await tx.select().from(networks).where(eq(networks.workspaceId, workspaceId)),
    objects: await loadObjects(tx, workspaceId),
  };
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

const isLan = (network: DocumentedNetwork) => network.kind === "lan";

/** The network whose ranges have the address, a LAN first. */
const covering = <N extends DocumentedNetwork>(networks: readonly N[], ip: string) => {
  const own = [...networks].sort(byId).filter((n) => n.kind !== "internet");
  return [...own.filter(isLan), ...own.filter((n) => !isLan(n))].find((n) =>
    inRanges(ip, n.ranges),
  );
};

/** The network for an address, a LAN first; without an address, the only LAN. */
export function networkFor<N extends DocumentedNetwork>(
  networks: readonly N[],
  ip: string | undefined,
): N | undefined {
  const lans = networks.filter(isLan);
  const only = lans.length === 1 ? lans[0] : undefined;
  if (!ip) return only;
  // Few enter the IPv6 range of their LAN, so not being covered says little.
  return covering(networks, ip) ?? (isIpv6(ip) ? only : undefined);
}

/** The network a card is in, as far as it is documented. */
function networkOfNic<N extends DocumentedNetwork>(
  nic: SourceNic,
  networks: readonly N[],
): N | undefined {
  if (nic.internet) return networks.find((n) => n.kind === "internet");
  const addresses = [...nic.addresses].sort(compareAddresses);
  if (nic.network?.kind !== "vpn") return networkFor(networks, addresses[0]);
  // Never guessed to be the LAN, and documented with the ranges of either family.
  for (const address of addresses) {
    const network = covering(networks, address);
    if (network) return network;
  }
  return undefined;
}

const holds = (entry: DocumentedInterface, nic: SourceNic) =>
  entry.addresses.some((a) => nic.addresses.includes(a.address));

/** The one of a device's interfaces that is in the card's network, best the one with its address. */
function inSameNetwork<I extends DocumentedInterface>(
  nic: SourceNic,
  own: readonly I[],
  networks: readonly DocumentedNetwork[],
): I | undefined {
  const sorted = [...own].sort(byId);
  const network = networkOfNic(nic, networks);
  return sorted.find((e) => holds(e, nic)) ?? sorted.find((e) => e.networkId === network?.id);
}

/** The interface a card is: by its MAC address, or by its network where the source knows none. */
function interfaceOf<I extends DocumentedInterface>(
  nic: SourceNic,
  own: readonly I[],
  networks: readonly DocumentedNetwork[],
): I | undefined {
  if (nic.mac) return own.find((e) => e.mac === nic.mac);
  return nic.addresses.length > 0 ? inSameNetwork(nic, own, networks) : undefined;
}

/** The cards sources see in this interface's device that are this interface. */
function cardsOf(entry: DocumentedInterface, { interfaces, networks, objects }: Addressing) {
  const own = interfaces.filter((e) => e.deviceId === entry.deviceId);
  return assignedTo(objects, entry.deviceId).flatMap((object) =>
    (object.data.nics ?? [])
      .filter((nic) => interfaceOf(nic, own, networks)?.id === entry.id)
      .map((nic) => ({ object, nic })),
  );
}

/** The source that has this interface: it can't be deleted, and what identifies it is fixed. */
export function deliveredInterface(entry: DocumentedInterface, addressing: Addressing) {
  const cards = cardsOf(entry, addressing).filter(({ object }) => !object.goneAt);
  const [card] = cards;
  if (!card) return null;
  return {
    source: card.object.source.name,
    /** Where the source knows no MAC address, the network says which interface it is. */
    by: cards.some(({ nic }) => !nic.mac) ? ("network" as const) : ("mac" as const),
  };
}

/**
 * The addresses of an interface: what was entered, and what sources say about it. Leases count for
 * its MAC address, as far as they are in the network; the cards of assigned objects always. What a
 * source says goes before the same address entered; what is gone shows only while nothing current
 * replaces it.
 */
export function shownAddresses(entry: DocumentedInterface, addressing: Addressing): ShownAddress[] {
  const ranges = addressing.networks.find((n) => n.id === entry.networkId)?.ranges ?? [];
  const said = [
    ...addressing.objects.flatMap((object) => {
      const { lease } = object.data;
      if (!lease || lease.mac !== entry.mac || object.ignored) return [];
      if (!inRanges(lease.address, ranges)) return [];
      const method = lease.static ? ("static" as const) : ("dhcp" as const);
      return { object, address: lease.address, method };
    }),
    ...cardsOf(entry, addressing).flatMap(({ object, nic }) =>
      nic.addresses.map((address) => ({ object, address, method: null })),
    ),
  ];
  const shown: ShownAddress[] = [];
  for (const { object, address, method } of said) {
    if (object.goneAt || shown.some((a) => a.address === address)) continue;
    shown.push({ address, method, source: object.source.name, delivered: true });
  }
  const entered = entry.addresses.filter((a) => !shown.some((b) => b.address === a.address));
  if (shown.length === 0) {
    for (const { object, address, method } of said) {
      if ([...shown, ...entered].some((a) => a.address === address)) continue;
      shown.push({ address, method, source: object.source.name, delivered: true, gone: true });
    }
  }
  return [...shown, ...entered.map(({ address, method }) => ({ address, method }))].sort((a, b) =>
    compareAddresses(a.address, b.address),
  );
}

/** The workspace's interfaces with the addresses they have now. */
export async function loadInterfaces(tx: Tx, workspaceId: string) {
  const addressing = await loadAddressing(tx, workspaceId);
  return addressing.interfaces.map((entry) => ({
    ...entry,
    addresses: shownAddresses(entry, addressing).filter((a) => !a.gone),
  }));
}

/**
 * Gives devices the interfaces sources see in them, as far as a network is known for them; private
 * networks of a provider and a tailnet are created. An interface without a MAC address in the same network is
 * taken to be the one. Addresses a source says are no longer kept as entered, or they would outlive
 * a change there.
 */
export async function applyInterfaces(tx: Tx, workspaceId: string) {
  const { interfaces: rows, networks: nets, objects } = await loadAddressing(tx, workspaceId);
  for (const object of objects) {
    const { deviceId } = object;
    if (!deviceId || object.goneAt) continue;
    for (const nic of object.data.nics ?? []) {
      // Another device has it: whoever documented that knows better.
      if (nic.mac && rows.some((e) => e.mac === nic.mac && e.deviceId !== deviceId)) continue;
      if (!nic.mac && nic.addresses.length === 0) continue;
      const own = rows.filter((e) => e.deviceId === deviceId);
      const known = interfaceOf(nic, own, nets);
      const same =
        known ??
        inSameNetwork(
          nic,
          own.filter((e) => e.mac === null),
          nets,
        );
      if (same) {
        const addresses = same.addresses.filter((a) => !nic.addresses.includes(a.address));
        const mac = same.mac ?? nic.mac;
        if (mac === same.mac && addresses.length === same.addresses.length) continue;
        Object.assign(same, { mac, addresses });
        await tx.update(interfaces).set({ mac, addresses }).where(eq(interfaces.id, same.id));
        continue;
      }
      let network = networkOfNic(nic, nets);
      if (!network && nic.network) {
        [network] = await tx
          .insert(networks)
          .values({
            workspaceId,
            name: nic.network.name.slice(0, 100),
            kind: nic.network.kind ?? "provider",
            ranges: [nic.network.range, ...(nic.network.furtherRanges ?? [])],
          })
          .returning();
        if (network) nets.push(network);
      }
      if (!network) continue;
      const created = await tx
        .insert(interfaces)
        .values({
          workspaceId,
          deviceId,
          networkId: network.id,
          name: nic.name.slice(0, 64),
          mac: nic.mac,
          addresses: [],
        })
        .returning();
      rows.push(...created);
    }
  }
}

/** Enters the addresses only these objects say, before they stop saying them. */
export async function keepAddresses(
  tx: Tx,
  workspaceId: string,
  leaving: (object: SourceObject) => boolean,
) {
  const addressing = await loadAddressing(tx, workspaceId);
  const without = { ...addressing, objects: addressing.objects.filter((o) => !leaving(o)) };
  for (const entry of addressing.interfaces) {
    const after = shownAddresses(entry, without);
    const lost = shownAddresses(entry, addressing).filter(
      (a) => !a.gone && !after.some((b) => b.address === a.address),
    );
    if (lost.length === 0) continue;
    const addresses = [
      ...entry.addresses,
      ...lost.map(({ address, method }) => ({ address, method: method ?? ("static" as const) })),
    ];
    await tx.update(interfaces).set({ addresses }).where(eq(interfaces.id, entry.id));
  }
}
