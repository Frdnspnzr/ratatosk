# Architecture decision records

Short records of decisions that are hard to reverse. Format: [template.md](template.md).
Status is one of _Proposed_, _Accepted_, _Superseded by NNNN_.

**0001–0099** came with the foundation Ratatosk was started from
([ADR 0100](0100-snapshot-of-the-app-template.md)) and keep their numbers, because code comments refer
to them. Some were first written for a budgeting app: read _budget_ as _workspace_. Gaps in the
numbers are decisions that don't apply here. **0100 and up** are Ratatosk's own.

## Foundation

| #                                                   | Decision                                                           | Status   |
| --------------------------------------------------- | ------------------------------------------------------------------ | -------- |
| [0001](0001-record-architecture-decisions.md)       | Record architecture decisions                                      | Accepted |
| [0002](0002-typescript-monorepo.md)                 | TypeScript monorepo, server runs on Node type stripping            | Accepted |
| [0003](0003-postgresql.md)                          | PostgreSQL as the only datastore                                   | Accepted |
| [0007](0007-authentication-with-better-auth.md)     | Authentication with better-auth                                    | Proposed |
| [0008](0008-web-stack.md)                           | Web: React SPA with Vite, TanStack, Mantine                        | Accepted |
| [0009](0009-updates-via-updater-sidecar.md)         | Updates from the admin page via an updater sidecar                 | Accepted |
| [0018](0018-release-channels.md)                    | Releases and update channels: moving tags, notes in the image      | Accepted |
| [0019](0019-migration-path-check.md)                | Updates only with a valid migration path, rollback if DB unchanged | Accepted |
| [0021](0021-two-factor-authentication-with-totp.md) | Two-factor authentication with TOTP (optional, per user)           | Accepted |
| [0022](0022-password-rules-and-breach-check.md)     | Password rules: 12 characters, breached passwords rejected         | Accepted |
| [0023](0023-per-account-sign-in-backoff.md)         | Per-account backoff for wrong passwords                            | See 0034 |
| [0024](0024-sessions-and-user-management.md)        | Sessions, disabling and deleting users, one instance owner         | Accepted |
| [0025](0025-signed-images-and-verified-updates.md)  | Signed images, verified by the updater; pinned build inputs        | Accepted |
| [0026](0026-csrf-protection-by-origin.md)           | CSRF protection: state-changing requests only from the app origin  | Accepted |
| [0027](0027-workspace-as-isolation-boundary.md)     | The workspace is the boundary of all data                          | Accepted |
| [0033](0033-license-agpl.md)                        | License: AGPL-3.0-or-later, no CLA                                 | Accepted |
| [0034](0034-known-device-backoff.md)                | Independent password backoff for known devices                     | Accepted |
| [0035](0035-setup-token.md)                         | Require a setup token for the first account                        | Accepted |

## Ratatosk

| #                                                  | Decision                                                       | Status   |
| -------------------------------------------------- | -------------------------------------------------------------- | -------- |
| [0100](0100-snapshot-of-the-app-template.md)       | Start from a snapshot of the app template, without a link      | Accepted |
| [0101](0101-english-only-ui.md)                    | English only, no translation layer                             | Accepted |
| [0102](0102-devices-forms-and-roles.md)            | A device has one form and many roles; hardware is separate     | Accepted |
| [0103](0103-integrations.md)                       | Integrations are the backbone of everything automatic          | Accepted |
| [0104](0104-status-model.md)                       | Status: own checks first, then causes and what they affect     | Accepted |
| [0105](0105-probe.md)                              | A probe in the host's network, connecting to the app           | Accepted |
| [0106](0106-backlog-in-the-repository.md)          | The backlog lives in the repository, for now                   | See 0112 |
| [0107](0107-scanning-by-arp-without-privileges.md) | Scanning by ARP, without privileges                            | Accepted |
| [0108](0108-checks-run-by-the-probe.md)            | Checks are run by the probe                                    | Accepted |
| [0109](0109-sources.md)                            | The app reads sources; delivered values are computed           | Accepted |
| [0110](0110-connections-without-ports.md)          | Connections without ports; the way is computed                 | Accepted |
| [0111](0111-storage-and-hetzner.md)                | A full storage only warns; Hetzner is one fixed address        | Accepted |
| [0112](0112-backlog-in-leeroy.md)                  | The backlog lives in Leeroy                                    | Accepted |
| [0113](0113-domains-resolved-by-the-app.md)        | Domains are resolved by the app and judged on reading          | Accepted |
| [0114](0114-ipv6-on-interfaces.md)                 | IPv6: ranges on interfaces, delivered addresses stay live      | Accepted |
| [0115](0115-interfaces-from-sources.md)            | Interfaces come from the source as a whole                     | Accepted |
| [0116](0116-notifications-from-state.md)           | Notifications come from the current status, queued per channel | Accepted |
| [0117](0117-dhcp-ranges-from-sources.md)           | DHCP ranges: a source goes before what was entered             | Accepted |
| [0118](0118-oauth-tokens-for-sources.md)           | A source may exchange its credential for a token               | Accepted |
