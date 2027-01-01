# Documentation

| Document                                             | What's in it                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| [vision.md](vision.md)                               | Why this exists, product principles, hard requirements and their status |
| [../GLOSSARY.md](../GLOSSARY.md)                     | The domain's terms, used the same way in code, UI and docs              |
| [design.md](design.md)                               | How the UI looks and why                                                |
| [architecture.md](architecture.md)                   | System overview, repository layout, runtime                             |
| [platform.md](platform.md)                           | Users, workspaces, roles, single-person mode                            |
| [domain/inventory.md](domain/inventory.md)           | Locations, devices, networks, hardware, discovery and their rules       |
| [domain/network.md](domain/network.md)               | Connections, Wi-Fi, the way to the internet and the map                 |
| [domain/monitoring.md](domain/monitoring.md)         | Clusters, services, checks, status, domains and the heartbeat           |
| [domain/notifications.md](domain/notifications.md)   | Channels, their rules, messages and delivery                            |
| [domain/storage.md](domain/storage.md)               | Storage, who uses it and when it counts as full                         |
| [domain/integrations.md](domain/integrations.md)     | Sources, metrics, Proxmox VE, AdGuard Home, Hetzner and Healthchecks    |
| [operations/deployment.md](operations/deployment.md) | Running Ratatosk with Docker                                            |
| [operations/releasing.md](operations/releasing.md)   | Cutting releases, release notes, update channels                        |
| [development.md](development.md)                     | Local setup, commands, workflow, conventions                            |
| [adr/](adr/README.md)                                | Architecture decision records                                           |

Areas of the domain get a document under `domain/` and external services one under
`integrations/` when they are built, linked here.

Docs are part of the code: a change that alters behaviour described here updates the doc in the
same commit. Decisions that are hard to reverse get an ADR.
