---

id: RTK-30
title: Metrics from node_exporter
type: Feature
status: Backlog
priority: medium
labels: [Integrations]
milestone: "later"
blocked_by: [RTK-16]
---

Memory and disk usage for servers whose provider doesn't report them.

## Acceptance criteria

- Reads a `node_exporter` endpoint through the probe or the app.
- Appears as another source for the metrics of a device.
