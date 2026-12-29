---

id: RTK-18
title: AdGuard Home
type: Feature
status: Implemented
priority: medium
labels: [Integrations, Networks]
milestone: "0.4"
blocked_by: [RTK-16]
---

DHCP leases, static and dynamic, as addresses of a network.

## Acceptance criteria

- Leases are matched to interfaces by MAC address; unknown ones appear in Discovery.
- Scan results get hostnames from leases.
- Setting it up says clearly that AdGuard has no read-only accounts and a full login is stored.
