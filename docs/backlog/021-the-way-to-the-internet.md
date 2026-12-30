---

id: RTK-21
title: The way to the internet
type: Feature
status: Implemented
priority: high
labels: [Networks]
milestone: "0.5"
blocked_by: [RTK-19, RTK-20]
---

Example: console, cable, switch, cable, access point, mesh, router, provider line, internet.

## Acceptance criteria

- Every device page shows the shortest way to the provider line, over cables, wireless links and Wi-Fi.
- If there are other ways, it says so and can show them.
- No way is shown as such, with the point where it ends.
- Computed in `packages/core`.

## Notes

Only routers, internet gateways, switches, access points (and hosts of virtual ones) and passive points pass a way on (ADR 0110). Up to five ways are listed.
