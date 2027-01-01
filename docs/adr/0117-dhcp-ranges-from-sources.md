# 0117 — DHCP ranges: a source goes before what was entered

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

The address map shows which addresses of a network the DHCP server hands out. AdGuard Home knows its
range; other DHCP servers, like the one in a router, have no integration. A source is not bound to a
network: it only says addresses.

## Decision

- **A source keeps the ranges of its last successful read** (`sources.dhcp_ranges`). They are not
  objects: there is nothing to assign, ignore or document about them.
- **They belong to the network that covers them**, a LAN first, decided on every read of the
  inventory like the network of a lease.
- **If a source says a range for a network, what was entered there doesn't count.** It is kept and
  counts again once no source says one. Showing both would keep a range alive that was changed in the
  DHCP server.

## Consequences

- Two sources that serve one network are both shown.
- While a source can't be read, its last range stays, as its leases do.
- Where two networks use the same range, the DHCP range shows only in the first one.
- IPv6 ranges can be entered; AdGuard Home's is not read, as it only has a start.
