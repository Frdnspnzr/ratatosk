# 0110 — Connections without ports; the way is computed

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

The question is which cable goes where and how a device reaches the internet, not which port of a
switch it is in ([vision](../vision.md), principle 2). Without ports, a way has to be derived from
who is connected to whom, and not every connected thing passes traffic on.

## Decision

- A **connection** joins two ends, each a device or a connection point. It is a cable or a wireless
  link and has no ports.
- **Wi-Fi** is not a connection: interfaces join a Wi-Fi as a whole, and it is broadcast by any
  number of access points.
- The **way to the internet** is computed in `packages/core` and never stored. It leads to a
  connection point of the kind provider line, over connections, Wi-Fi and, for virtual devices, the
  host they run on.
- A way passes only through devices with the role router, internet gateway, switch or access point,
  through a device hosting such a virtual device, and through wall sockets and patch panels.

## Consequences

- Documenting stays quick: two ends are enough.
- A wall socket or patch panel passes from any of its cables to any other. Where that would suggest a
  way that doesn't exist, it has to be documented as several connection points (one per outlet).
- A device that forwards without one of these roles cuts the way; giving it the role fixes it.
- Ports could be added to the ends of a connection later without changing what is there.
