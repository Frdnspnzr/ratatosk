# 0103 — Integrations are the backbone of everything automatic

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Most of what Ratatosk knows by itself comes from somewhere else: virtual machines from Proxmox,
leases from AdGuard, rented servers from Hetzner, check results from Healthchecks. No source knows
everything: Hetzner's API reports CPU, disk I/O and network of a server, but neither memory nor disk
usage; Proxmox knows the usage of a VM's disk only through the guest agent. More sources will be
added, and they will overlap.

## Decision

- An **integration** is a module that declares what it can do: find objects, deliver metrics, offer
  checks, deliver addresses. Each part is optional.
- An integration can be configured any number of times. Its objects are **assigned** by the user to
  devices, services, storages or clusters. Matching objects are suggested, by MAC address first.
- Ping, TCP, HTTP and DNS go through the same interface. They are always available and need no
  configuration.
- Every metric of a device or storage has one source at a time. Ratatosk picks one, the user can
  change it, and a metric without a source is shown as such.
- **Ownership:** fields delivered by a source are read-only in Ratatosk; name, notes, hardware and
  services belong to the user. An object that disappears at its source is marked as gone and never
  deleted automatically.
- Integrations live in this repository. There are no third-party plugins at runtime: they would run
  with access to every stored credential.
- Integrations take an injected `fetch`, know nothing about the database and only ever send reading
  requests ([ADR 0118](0118-oauth-tokens-for-sources.md): the one that gets a token counts as one).
  Credentials are encrypted at rest (`lib/secret-box.ts`).

The interface is shaped by the first two real users (ping/HTTP and Proxmox), not designed ahead.

## Consequences

- A new source adds a module and appears wherever its data fits.
- Some systems have no read-only credentials (AdGuard Home). Ratatosk then stores a full login although
  it only reads; the UI says so when the integration is set up.
