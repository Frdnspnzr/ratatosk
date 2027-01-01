# Integrations: sources, objects, metrics

Terms as in the [glossary](../../GLOSSARY.md). Schema:
[`schema.ts`](../../apps/server/src/db/schema.ts).

```
sources ──< source_objects ── devices / clusters / storages / services (assignment)
devices ──< metric_settings, metric_samples, metric_hours
```

## API

Under `/api/workspaces/:workspaceId`. Setting up a source is for owners (`…/sources`, and
`…/sources/certificate`, `…/sources/test`); editors assign (`…/source-objects/create`, `assign`,
`ignore`), read a source now (`…/sources/:id/sync`) and set thresholds
(`…/devices/:id/metrics/:metric`). The inventory carries what sources deliver about each device.

## Sources

- The app reads them once a minute, after saving and on request ([ADR 0109](../adr/0109-sources.md)).
  Integrations only send `GET` requests, apart from the one that gets Tailscale's token
  ([ADR 0118](../adr/0118-oauth-tokens-for-sources.md)), and follow no redirects.
- "Add source" first asks which integration, from a searchable list, then for the settings of exactly
  that one. What the list and the settings say about an integration is in
  [`integrations.tsx`](../../apps/web/src/integrations.tsx).
- A source is saved only if it can be read. The credential is stored encrypted, never returned, and
  only reused while kind, address and user stay as they were.
- A certificate that can't be verified is accepted by pinning its SHA-256 fingerprint. After a
  renewal, edit the source, check the certificate and accept the new one; the credential stays.
  Pinning a source that was verified until then asks for the credential again.
- Certificates that renew themselves (ACME) from your own CA shouldn't be pinned:
  [give the app the CA](../operations/deployment.md#your-own-certificate-authority).
- A source that can't be read keeps its objects and shows why. After an error, or five minutes
  without a successful read, everything it says is Unknown.

## Objects

| Source       | Objects                                      | Delivers                                                   |
| ------------ | -------------------------------------------- | ---------------------------------------------------------- |
| Proxmox VE   | cluster, nodes, virtual machines, containers | status, placement, CPU, memory, disk                       |
| AdGuard Home | DHCP leases                                  | addresses and DHCP range of a network, hostnames for scans |
| Hetzner      | servers, volumes, Storage Boxes              | status, CPU, network, sizes, box usage                     |
| Healthchecks | checks                                       | status                                                     |
| Tailscale    | devices of the tailnet                       | Tailscale addresses                                        |

- An object is assigned to a device (a cluster object to a cluster, a volume or Storage Box to a
  storage), at most one per source and target. A Healthchecks check is assigned to a service,
  which can have any number of them. Suggestions match by MAC address, then by name
  ([Tailscale](#tailscale) has no MAC addresses and goes by IP addresses first). Unassigned ones appear in Discovery.
- Every read adds the interfaces a source sees in an assigned device, where a network covers them
  ([ADR 0115](../adr/0115-interfaces-from-sources.md)). They can't be deleted while the source has
  them. If the source is removed or the device unassigned, they stay with their last addresses.
- The table of objects renders only the rows in view and is filtered in the browser: by name (every
  word, in any order), by address (part of one, a range like `192.0.2.0/24`, or a MAC address in any
  spelling), by kind, source and whether an object is assigned. The buttons above it change the
  selected objects that the filters show; the menu of a row changes only that object.
- Leases are not assigned: a lease belongs to whoever has its MAC address. Its address is shown on
  that interface when the network covers it, computed on every read, so nothing entered changes.
- The addresses of an assigned device, IPv4 and IPv6, are shown on the interface with the MAC address
  (for a rented server, on the one in "Internet"), computed on every read too and read-only. While a
  machine is off or can't be asked, the last known ones stay. Further ones can be entered.
- An object that disappears is marked as gone and kept. Its device is Unknown.

**Delivered and read-only:** where a virtual device runs (server, or cluster and current node), which
cluster a node belongs to, the server a volume is attached to, sizes and usage of storage, and
the interfaces and addresses it knows. Name, notes, roles beyond what the object implies,
hardware and services stay the user's.

## Status

Besides its checks, a device's own status takes what its objects say (running: OK, stopped: Down,
gone or unreadable: Unknown; Tailscale says nothing about it) and its metrics against the thresholds (memory warns from 90 %, disk
warns from 80 % and is Down from 95 %; adjustable per device).

A service takes what its Healthchecks checks say: up is OK, late (`grace`) a Warning, down is
Down; new, paused, gone or unreadable is Unknown.

## Metrics

A metric of a device has one source at a time, chosen automatically and changeable. Values are kept
raw for 7 days and as hourly minimum, average and maximum for a year. The disk usage of a virtual
machine is the sum over its filesystems as the QEMU guest agent reports them.

## Proxmox VE

Create a user and an API token that can only read (on a node's shell):

```sh
pveum user add ratatosk@pve
pveum acl modify / --users ratatosk@pve --roles PVEAuditor
pveum user token add ratatosk@pve read --privsep 0
```

The token ID is `ratatosk@pve!read`. `Sys.Audit` and `VM.Audit` are required.
`VM.GuestAgent.Audit` (Proxmox VE 9) gives the disk usage and addresses of virtual machines, which
also need the QEMU guest agent; without it they are shown as unavailable. A token that can do more
than read is accepted with a warning.

A node's IPv6 address is the one set up in its network configuration next to the address it is known
by; one from SLAAC isn't in there and has to be entered.

## AdGuard Home

Its web address, user name and password. AdGuard Home has no read-only accounts, so a full login is
stored.

The IPv4 range its DHCP server hands out becomes the DHCP range of the network that covers it, as
long as DHCP is enabled there.

## Hetzner

One source per Cloud project: in the Hetzner Console, under Security, create an API token with the
permission **Read**. No address is asked for; the token is only sent to `api.hetzner.cloud` and
`api.hetzner.com` (Storage Boxes).

- A server becomes a hosted device. Its public IPv4 address goes into "Internet", its private
  networks into provider networks (created if none covers the address). Its public IPv6 network
  (a `/64`) is shown there as a range: Hetzner doesn't say which of its addresses the server uses.
- CPU is the share of all cores; network traffic is in bytes per second. Hetzner delivers neither
  memory nor disk usage, so they are shown as unavailable. Object Storage has no API (RAT-29).
- A volume has a size but no usage. A Storage Box has both.
- Each read asks once per running server for its metrics. Hetzner allows 3600 requests per hour and
  project, enough for about 50 servers at one read a minute.

## Healthchecks

One source per project: in the project's settings, create a **read-only** API key. The address is
`https://healthchecks.io` or your own instance. A key that can also change checks is accepted with a
warning. Checks can't be created as services; assign them to existing ones under Integrations.

For Ratatosk reporting to Healthchecks that it is alive, see
[monitoring](monitoring.md#heartbeat).

## Tailscale

One source per tailnet: in the admin console, under Settings, Trust credentials, create an OAuth
credential that can only read devices (scope `devices:core:read`). A client that can do more is
accepted with a warning. No address is asked for; the client is only sent to `api.tailscale.com`.

- It delivers the Tailscale addresses of assigned devices and nothing else. Whether a device is
  connected to Tailscale isn't shown and never changes its status.
- The addresses go into the network that covers them. If there is none, a VPN "Tailscale" with
  Tailscale's two ranges is created. Several tailnets share it, as their ranges are the same.
- A device is suggested by the first of these that exactly one has: one of the Tailscale addresses,
  an address the device is reached at directly (its `endpoints`; what is documented in "Internet"
  doesn't count, since everything behind a router shares that), its name.
- Devices shared in from another tailnet and ephemeral ones are left out.
- A device created from one is physical and has no roles: Tailscale doesn't say what it is.
- A device registered again in Tailscale is a new object. Unassign the old one, which is gone, first.
