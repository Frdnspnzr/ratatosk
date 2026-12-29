---

id: RTK-27
title: Report to Healthchecks that Ratatosk is alive
type: Feature
status: Backlog
priority: medium
labels: [Monitoring, Ops]
milestone: "0.7"
blocked_by: []
---

If the machine Ratatosk runs on dies, nobody tells. A regular ping to a Healthchecks URL closes that gap.

## Acceptance criteria

- A ping URL can be set in the settings; Ratatosk pings it every minute while the app and its jobs work.
- The documentation says that Healthchecks has to run somewhere else for this to help.
