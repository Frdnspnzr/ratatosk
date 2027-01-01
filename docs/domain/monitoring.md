# Monitoring: clusters, services, checks, status

Terms as in the [glossary](../../GLOSSARY.md). Schema:
[`schema.ts`](../../apps/server/src/db/schema.ts).

```
clusters ──< devices (nodes)          devices ──< devices (virtual, on a server)
clusters ──< devices (virtual)        devices ──< services ──< services
devices, services ──< checks          status_events, thing_statuses
services, devices ──< domains         workspaces ──< heartbeats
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

A service also takes what the [Healthchecks checks](integrations.md#healthchecks) assigned to it
say.

[ADR 0104](../adr/0104-status-model.md) (for [storage](storage.md#status) too), as pure functions in
[`status.ts`](../../packages/core/src/status.ts). Something without checks and without a status from
below has none and isn't shown on the dashboard. Pausing a thing also pauses what depends on it.

Statuses are recomputed after results, when the status is read and once a minute, so that what
changes by time alone (a probe that is gone) is stored as an event too.

Whoever wants to hear about a status without looking sets up
[notifications](notifications.md).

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

## Domains

A domain is a DNS name with one expectation ([ADR 0113](../adr/0113-domains-resolved-by-the-app.md)):

| Should point at | Right when                                                         |
| --------------- | ------------------------------------------------------------------ |
| a service       | every address found belongs to the host it runs on, however nested |
| a device        | every address found is one of its addresses                        |
| addresses       | every address found is one of them                                 |
| a CNAME         | the name is in the chain of CNAMEs                                 |

A and AAAA records are compared; an address in an IPv6 range of the target belongs to it. The target
may have more addresses (one in a VPN, for example), and a missing AAAA record is fine; no address record at all is Down. Behind NAT, a public name points at the router, not at the
host: expect the router (with its public address in "Internet"), a fixed address or a CNAME.

Domains are looked up every five minutes, after saving and on request, at `1.1.1.1` (then `9.9.9.9`)
or at the resolver named for the domain, for example the one in your network. The same name can be
watched once per resolver. A wrong answer is Down at once. No answer, a target without a known
address or no lookup for 15 minutes is Unknown. What was found is judged when it is read, so a
service that moves changes the verdict right away. A domain depends on its service or device and is
Affected while that is down. A service or device that domains expect can't be deleted.

Owners set domains up (`…/domains`); editors look one up (`…/domains/:id/lookup`) and pause it.

## Heartbeat

If the machine Ratatosk runs on dies, Ratatosk can't say so. Under **Settings**, the workspace's
owner can enter a ping URL, for example of a check in Healthchecks (period 1 minute, a few minutes
of grace). Ratatosk calls it every minute while its database and background jobs work, and stays
silent when one of them is stuck. **Healthchecks has to run somewhere else**: on the same machine
both would go silent together. `…/heartbeat` (owner) reads and sets it.
