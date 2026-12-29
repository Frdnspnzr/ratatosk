# 0108 — Checks are run by the probe

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Checks ask things inside the user's network: a ping to a switch, a page on a host that only resolves
there. The app sits in Docker's bridge network and should reach as little as possible
([ADR 0105](0105-probe.md)). The probe is where the network is, and runs without privileges.

Ping is the awkward one. BusyBox's `ping`, the one in the image's base, only opens a raw socket and
gives up without `CAP_NET_RAW`.

## Decision

- **The probe runs every check.** The app hands it its checks in the answer to each report; the probe
  decides when each is due, runs up to 16 at once and posts results to `/api/probe/results`. A check
  without a chosen probe goes to the oldest connected one, so to exactly one.
- **The probe only says what happened** (ok, warning, failed, or "couldn't tell"). Three failures in
  a row make a check down; that and every other rule is in `packages/core`. A result older than three
  intervals (at least three minutes) counts as Unknown, so a dead probe turns checks Unknown rather
  than leaving them green.
- **Ping uses iputils' `ping`**, added to the image, which falls back to an unprivileged ICMP socket.
  The host allows that with `net.ipv4.ping_group_range`. `compose.yaml` gets no capability. If the
  host forbids it, the check is Unknown and says so.
- **Only owners set up checks**, since a check makes the probe send requests to any address in the
  network.

## Consequences

- Without a probe there are no checks.
- A probe on a host whose `ping_group_range` excludes its user can't ping; TCP and HTTP still work.
- The image gains an Alpine package, which (unlike the base images) isn't pinned by digest.
- Results are what the probe says: whoever has `PROBE_TOKEN` can report a broken thing as fine, for
  the checks of probes they registered or can impersonate by name.
