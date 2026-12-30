# 0111 — A full storage only warns; Hetzner is one fixed address

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

[ADR 0104](0104-status-model.md) lets Down spread to whatever depends on a thing, and gives disk
usage a threshold at which it is Down. A storage that is full still serves what is on it, and the
services using it usually still run. Hetzner is the first source that isn't something the user
installed: there is no address to enter, and its token must not travel anywhere else.

## Decision

- A storage's usage can only make it **Warning** (from 80 % of its capacity, adjustable; without a
  capacity from an amount set by hand). Down comes from its checks or its source, and only that
  affects the services using it.
- A source of kind Hetzner consists of a token only. The integration reads from
  `api.hetzner.cloud` and `api.hetzner.com` (Storage Boxes); an address sent by a client is
  discarded.
- What a source says about a storage's size and usage is computed on reading, like other delivered
  values ([ADR 0109](0109-sources.md)); where a volume is attached is written onto the storage, like
  the placement of virtual devices.
- A rented server's addresses become ordinary interfaces when it is created or assigned, including
  its private network if none covers the address yet. They are not updated afterwards.

## Consequences

- A disk that runs completely full shows as Warning until a check of it or of a service on it fails.
- A server that gets another address at Hetzner has to be edited by hand.
- Network traffic is a metric in bytes per second, without thresholds.
