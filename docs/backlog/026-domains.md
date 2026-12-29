---

id: RTK-26
title: Domains
type: Feature
status: Backlog
priority: high
labels: [Monitoring, Networks]
milestone: "0.7"
blocked_by: [RTK-13]
---

Does this name still point where it should?

## Acceptance criteria

- Expectations: the host a service currently runs on, a device, or a fixed address or CNAME.
- A and AAAA records are compared; every address found must belong to the target, a missing AAAA record is fine.
- Moving a service to another host changes the expectation by itself.
- A public resolver by default, another one per domain if needed. Every five minutes.
