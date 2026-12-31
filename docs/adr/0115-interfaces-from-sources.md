# 0115 — Interfaces come from the source as a whole

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

IPv4 addresses were copied when a device was created, IPv6 addresses computed on reading
([ADR 0114](0114-ipv6-on-interfaces.md)). So one could be edited against the source and the other
not, a changed IPv4 address was never noticed, and a deleted interface stayed away for ever.

## Decision

- **Every address a source says is delivered the same way**: computed on reading, shown with its
  source, not editable. Further addresses can be entered next to them.
- **Each read adds missing interfaces** to the assigned device, in the network that covers the
  address. An interface is recognized by its MAC address or, if the source knows none, by its
  network. One without a MAC address in the same network is taken to be the documented one.
- **While the source has an interface, it can't be deleted**, and what it is recognized by is fixed.
  Name, hostname, Wi-Fi and gateway stay the user's.
- **An address entered and said by the source is no longer kept as entered**, or it would outlive a
  change there. When the source leaves (unassigned or removed), what it said last is entered instead.

## Consequences

- No migration: addresses copied earlier disappear with the next read.
- A card nobody wants to see can't be hidden.
- If another device already has the MAC address, no interface is added; that one has to go first.
