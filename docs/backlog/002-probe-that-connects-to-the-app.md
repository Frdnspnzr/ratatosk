---

id: RTK-2
title: Probe that connects to the app
type: Feature
status: Implemented
priority: high
labels: [Ops, Monitoring]
milestone: "0.1"
blocked_by: []
---

Containers in a Docker bridge network don't see MAC addresses, so scanning needs the host's network. A separate container from the same image does that, and only that; the web app stays isolated.

## Acceptance criteria

- A `probe` service in `compose.yaml` with host networking runs from the same image with a different command.
- It registers with the app and reports regularly; the app never connects to it.
- The UI shows whether it is connected, since when, its version and the networks it is in.
- The updater replaces it together with the app. Updating an installation without a probe still works.
- It can be left out, or run on another machine with the same `compose.yaml` pattern.
