---

id: RTK-25
title: Healthchecks
type: Feature
status: Backlog
priority: high
labels: [Integrations, Monitoring]
milestone: "0.7"
blocked_by: [RTK-16]
---

Checks from a self-hosted or hosted Healthchecks instance decide the status of services.

## Acceptance criteria

- Works with a read-only API key per project.
- One or more checks can be assigned to a service. A failing check makes it Down, a late one gives a Warning.
