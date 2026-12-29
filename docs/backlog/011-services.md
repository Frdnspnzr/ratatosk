---

id: RTK-11
title: Services
type: Feature
status: Implemented
priority: high
labels: [Services]
milestone: "0.3"
blocked_by: [RTK-10]
---

What runs where, and in what.

## Acceptance criteria

- A service runs in a host or in another service, to any depth: Homarr in Docker on a virtual host in a cluster.
- "Managed by" links to another service and is information only.
- Cycles are refused.
- A service can have URLs.
- A host page shows its services as a tree.
