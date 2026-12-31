# Inventory: locations, devices, networks, hardware

Terms as in the [glossary](../../GLOSSARY.md). Schema:
[`schema.ts`](../../apps/server/src/db/schema.ts).

```
locations ──< devices ──< interfaces >── networks
    │            │
    └──< hardware ┘ (optional)

probes ──< scans ──< discovered_hosts ──> devices (optional)
```

All tables carry `workspace_id`. A new workspace starts with the location "Home" and the built-in
network "Internet" (`workspaces/create.ts`).

## API

`GET /api/workspaces/:workspaceId/inventory` returns locations, networks, devices with their
interfaces, and hardware at once. Pages, filters, address warnings and the search work from it.
Changes go to the area's own routes (`…/devices`, `…/networks`, `…/hardware`, `…/locations`,
`…/discovery`); they need the role editor and run one at a time per workspace
(`changeWorkspace`), so the rules below hold.

## Rules

Refused with `409 { error, message }`, where `message` says what stands in the way:

- A location used by a device or hardware, or a network with interfaces, can't be deleted.
- The internet can't be changed or deleted and has no gateway.
- A network has at most one gateway, an interface of a router or internet gateway. That role can't be
  removed while the device is a gateway.
- Hardware links at most as many devices and cables as its quantity.
- Connections and Wi-Fi have [their own rules](network.md#rules).
- Location names are unique, ignoring case.

Pointed out, not refused: an address outside its network's ranges (judged only against ranges of the
same family, link-local excepted) or used twice in one network (`addressWarnings` in
`packages/core`).

Deleting a device removes its interfaces and connections. Deleting hardware only removes the link.

## Values

- Money is an integer in minor units with an ISO 4217 code (`priceMinor`, `currency`).
- Addresses, ranges and MAC addresses are stored in their canonical spelling.
- An interface has single addresses and IPv6 ranges (`2001:db8:1::/64`,
  [ADR 0114](../adr/0114-ipv6-on-interfaces.md)). `2001:db8:1::1/64` is the address `2001:db8:1::1`;
  IPv4 ranges are refused. Checks never take a range as their target.
- What only a source says isn't judged against the network's ranges.

## Discovery

See [ADR 0107](../adr/0107-scanning-by-arp-without-privileges.md). A found host counts as known if it
was made into or assigned to a device, or if an interface has its MAC address. An IP address alone
counts only where MAC addresses can't tell (the interface has none, or the found one is randomized).
