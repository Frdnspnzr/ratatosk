# 0105 — A probe in the host's network, connecting to the app

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Scanning a network needs MAC addresses, and those are only visible inside the network itself. A
container in Docker's bridge network sees neither the hosts around it nor their MAC addresses. Giving
the app the host's network would solve that, but the app is what faces the browser, holds the
database connection and can decrypt stored credentials: it should be able to reach as little as
possible, not more.

Some networks also can't be reached from where the app runs (a server at a provider, a hosted
Ratatosk one day).

## Decision

A separate process, the **probe** (`apps/probe`), runs in the network and does the work there. It is
the same image with another command, like the updater ([ADR 0009](0009-updates-via-updater-sidecar.md)),
and a service with `network_mode: host` in `compose.yaml`.

- **The probe connects to the app, never the other way round** (`POST /api/probe/report`, every
  30 seconds). It opens no port, works behind NAT, and the app needs no address for it. Work for the
  probe will travel in the answers.
- **It authenticates with its own token**, `PROBE_TOKEN`, not with one derived from `APP_SECRET` as
  the updater does. The probe reads what strangers on the network send it, so it must not hold the key
  to the stored credentials. The price is one more line in `.env`.
- **It has no privileges beyond the host's network**: unprivileged user, no capabilities, read-only
  file system, no Docker socket, no database. If scanning needs a capability, it is added then.
- **It keeps no state.** Probes are told apart by name (default: the host's name), so several can use
  the same token, and one that is recreated is still the same probe.
- **Probes belong to a workspace** ([ADR 0027](0027-workspace-as-isolation-boundary.md)): the one of
  the instance owner, since the token belongs to the installation.
- **The updater moves it along** after the app is healthy. The probe is optional, so a missing service
  is skipped, and a failure is logged and doesn't fail the update.

## Consequences

- Without a probe everything except scanning and checks from inside the network works.
- A probe on another machine isn't updated by this installation's updater. The Settings page says when
  its version differs, and the API it uses must stay compatible for at least one version.
- Whoever has the token can register probes and report wrong networks, but can't read anything. Their
  number is limited.
- Several tenants on one installation would need a token per workspace, stored as a hash.
