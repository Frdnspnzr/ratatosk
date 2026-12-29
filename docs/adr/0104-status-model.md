# 0104 — Status: own checks first, then causes and what they affect

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Everything depends on something. When a server dies, every check of every service on it fails, and a
plain list of failures hides the one line that matters. On the other hand, a virtual device in a
cluster survives the loss of a node, and a warning about a full disk doesn't mean that the services
using it are broken.

## Decision

- Statuses are **OK**, **Warning**, **Down**, **Affected**, **Unknown** and **Paused**.
- A thing's **own status** is the worst result of its checks and metric thresholds. A check is down
  after three failures in a row. If nobody can answer (the source is unreachable), it is Unknown.
- Something that depends on a thing that is down is **Affected**, even if its own checks fail too:
  - a service: the service or host it runs in, and every storage it uses,
  - a virtual device: the server it runs on, or its cluster as a whole,
  - a storage: the device or cluster it is attached to.
- Warnings don't spread. "Managed by" doesn't spread.
- A cluster is in Warning while some of its nodes are down and Down when none is left.
- Default thresholds: disk usage warns at 80 % and is down at 95 %, memory warns at 90 %. All can be
  changed per thing. A storage without a capacity has no threshold unless the user sets one.
- The dashboard lists causes, each with what it affects.
- Every change of status is stored as an event with its time and kept forever. Raw metric values are
  kept for 7 days, hourly values for a year.

The rules are pure functions in `packages/core`.

## Consequences

- One dead disk is one line on the dashboard.
- The dependencies have to be entered for this to work, and dependency cycles have to be refused.
- Notifications can later be built on the stored events.
