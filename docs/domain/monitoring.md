# Monitoring: clusters, services, checks, status

Terms as in the [glossary](../../GLOSSARY.md). Schema:
[`schema.ts`](../../apps/server/src/db/schema.ts).

```
clusters ──< devices (nodes)          devices ──< devices (virtual, on a server)
clusters ──< devices (virtual)        devices ──< services ──< services
devices, services ──< checks          status_events, thing_statuses
```

## API

Under `/api/workspaces/:workspaceId`. The inventory (`…/inventory`) also returns clusters, services
and checks; `…/status` returns every status with its causes and the last 30 changes. Changes go to
`…/clusters` and `…/services` (role editor), `…/pause` (editor) and `…/checks` (owner,
[ADR 0108](../adr/0108-checks-run-by-the-probe.md)).

## Rules

- A node is a server and in one cluster. A virtual device runs on a server or on a cluster, not both;
  its current node is information only.
- A service runs on a server or inside another service, to any depth. "Managed by" is information.
  URLs are `http` or `https`.
- Cycles are refused. A device or service that carries something can't be deleted, nor can a cluster
  with virtual devices; a server role that is in use stays.
- A device that is only a client has no checks.

## Status

[ADR 0104](../adr/0104-status-model.md) (for [storage](storage.md#status) too), as pure functions in
[`status.ts`](../../packages/core/src/status.ts). Something without checks and without a status from
below has none and isn't shown on the dashboard. Pausing a thing also pauses what depends on it.

Statuses are recomputed after results, when the status is read and once a minute, so that what
changes by time alone (a probe that is gone) is stored as an event too.

## Checks

| Kind | Failed                                                    | Warning                  |
| ---- | --------------------------------------------------------- | ------------------------ |
| Ping | no answer                                                 |                          |
| TCP  | no connection                                             |                          |
| HTTP | no answer, unexpected status or text, invalid certificate | certificate expires soon |

The certificate warning comes 14 days ahead unless the check says otherwise; 0 turns it off, which
suits certificates that live only a day or so and renew themselves. An expired certificate still
fails (unless the check doesn't verify it).

Without an expected status, HTTP follows up to five redirects and takes any success. Checks are
offered from what is known (an interface's address, a service's URL) and only created when accepted.

### Targets

A target is typed in, or, for a check on a device, taken from one of its interfaces: the IP address
(IPv4 first) or the host name. For HTTP the protocol, port and path are chosen next to it. A linked
target is filled in each time the checks are handed to the probe, so it follows the interface. If
there is nothing left to take (say, the host name was removed), the check isn't run and is Unknown.
An interface that checks take a target from can't be deleted.
