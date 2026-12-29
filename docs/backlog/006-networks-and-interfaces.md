---

id: RTK-6
title: Networks and interfaces
type: Feature
status: Implemented
priority: high
labels: [Networks, Devices]
milestone: "0.2"
blocked_by: [RTK-5]
---

Networks are address spaces; devices are in them through interfaces.

## Acceptance criteria

- Networks with a kind (LAN, provider, VPN), IPv4 and IPv6 ranges and an optional VLAN ID. "Internet" exists from the start.
- Interfaces with optional MAC address and any number of addresses, each static or DHCP.
- A device can be in several networks; a router can be marked as the gateway of a network.
- An address outside the network's ranges or used twice in it is pointed out.
- A network page lists its devices by address.
