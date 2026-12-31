# 0114 — IPv6: ranges on interfaces, delivered addresses stay live

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

With IPv6, a machine often owns a whole network: a provider assigns a `/64` to a server and doesn't
say which addresses in it are used. At home, addresses come from SLAAC: their first half is the
prefix of the internet connection, which many providers change, and privacy addresses change daily.
Written down once, they would soon be wrong.

## Decision

- **An interface has addresses and IPv6 ranges**, in the same list. A range means that every address
  in it belongs to the device, so a domain may point at any of them. There are no IPv4 ranges.
- **Addresses from sources are computed on reading**, like those of leases
  ([ADR 0109](0109-sources.md)), and not copied onto the interface. They are not compared with the
  network's ranges. [ADR 0115](0115-interfaces-from-sources.md) extends this to IPv4 and to the
  interfaces themselves.
- **Not knowing isn't having none**: while a machine can't be asked, its last known addresses stay.
- DHCPv6 leases are not read.

## Consequences

- A changed prefix needs no maintenance where a source delivers the addresses. Elsewhere only stable
  addresses are worth entering.
- Two devices with overlapping ranges are not pointed out.
