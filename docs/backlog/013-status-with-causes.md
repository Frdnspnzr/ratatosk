---

id: RTK-13
title: Status with causes
type: Feature
status: Implemented
priority: high
labels: [Monitoring]
milestone: "0.3"
blocked_by: [RTK-11, RTK-12]
---

The rules of [ADR 0104](../adr/0104-status-model.md) as pure functions in `packages/core`.

## Acceptance criteria

- Own status, spreading along dependencies, clusters with lost nodes, pausing.
- Exhaustively tested, including cycles in broken data.
- Every change of status is stored with its time.
