---

id: RTK-12
title: Checks with ping, TCP and HTTP
type: Feature
status: Implemented
priority: high
labels: [Monitoring]
milestone: "0.3"
blocked_by: [RTK-2, RTK-11]
---

The first checks, run by the probe, through the interface all integrations will use ([ADR 0103](../adr/0103-integrations.md)).

## Acceptance criteria

- Ping, TCP port and HTTP(S) with expected status, optional text and a warning before the certificate expires (14 days by default, adjustable or off per check).
- Every 60 seconds by default; a check is down after three failures in a row.
- Suggested from what is known: a service with a URL is offered an HTTP check.
- Checks on services and on devices that aren't only clients.
- If the probe is gone, checks are Unknown, not Down.
