---

id: RTK-35
title: Tell services of the same name apart
type: Issue
status: Resolved
priority: medium
labels: [Services]
milestone: "0.3"
blocked_by: []
---

The same software often runs on several servers, and each needs its own service (Docker on every
Docker host). "Runs in" and "Managed by" then offered "Docker" twice with no way to tell which is
which.

## Acceptance criteria

- "Runs in" and "Managed by" name the server with every service, also a nested one: "Docker (apphost)".
- Typing the server's name in these fields finds its services.
- The search names the server as well.
- So do the dashboard, the causes of a status, "Runs in" and "Managed by" on a service's page and the
  edit and delete dialogs. Trees under a server stay without it.
