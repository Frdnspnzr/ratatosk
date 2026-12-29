# Backlog

Planned work, one file per item ([ADR 0106](../adr/0106-backlog-in-the-repository.md)). For an overview
run `pnpm backlog`; `pnpm backlog --all` includes finished items, `pnpm backlog 0.2` shows one
milestone.

## Milestones

Each one can be installed and used.

| Milestone | Content                                                     |
| --------- | ----------------------------------------------------------- |
| 0.1       | Sign-in, look, navigation, connected probe, working updates |
| 0.2       | Devices, networks, hardware, scan of the own network        |
| 0.3       | Services, clusters, checks, dashboard                       |
| 0.4       | Integrations: Proxmox VE and AdGuard Home                   |
| 0.5       | Connections, Wi-Fi, the way to the internet, map            |
| 0.6       | Storage and Hetzner                                         |
| 0.7       | Healthchecks and domains                                    |
| later     | Not planned for a version yet                               |

## Fields

- `id`: `RTK-` and the next free number, also the file name's prefix. Never reused.
- `type` and `status`:
  - Feature: `Backlog`, `In Progress`, `Implemented`, `Cancelled`
  - Issue (something doesn't work as intended): `New`, `In Progress`, `Resolved`, `Wont fix`
  - Task (maintenance, operations, documentation): `Backlog`, `In Progress`, `Done`, `Cancelled`
- `priority`: `high`, `medium`, `low`.
- `labels`: areas of the app, e.g. `Devices`, `Networks`, `Monitoring`, `Integrations`, `Ops`.
- `milestone`: one from above.
- `blocked_by`: items that have to be finished first.

The text says what is missing and why, then the acceptance criteria. Findings go under `## Notes`.
