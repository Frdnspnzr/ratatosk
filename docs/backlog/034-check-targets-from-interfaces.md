---

id: RTK-34
title: Check targets taken from interfaces
type: Feature
status: Implemented
priority: medium
labels: [Monitoring]
milestone: "0.3"
blocked_by: [RTK-6, RTK-12]
---

A check repeats what an interface already says and goes stale when the interface changes.

## Acceptance criteria

- On a device, a ping or TCP check can take its host from an interface: IP address or host name.
- An HTTP check can too, with HTTP or HTTPS, and optionally a port and path.
- The check always uses what the interface says now. Typing a target in stays possible.
