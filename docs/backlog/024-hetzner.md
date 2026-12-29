---

id: RTK-24
title: Hetzner
type: Feature
status: Backlog
priority: high
labels: [Integrations, Storage]
milestone: "0.6"
blocked_by: [RTK-16, RTK-23]
---

Rented servers, volumes and storage boxes.

## Acceptance criteria

- Works with a read-only API token per project.
- Servers with status, addresses, private networks, CPU and network metrics.
- Volumes with size, storage boxes with size and usage.
- Memory and disk usage of servers are shown as unavailable from this source.

## Notes

Checked in Hetzner's API specification, December 2026: server metrics are `cpu`, `disk` (I/O) and `network` only. There is no endpoint for object storage.
