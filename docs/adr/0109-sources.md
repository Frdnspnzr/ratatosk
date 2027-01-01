# 0109 — The app reads sources; what they deliver is computed, not written over

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

[ADR 0103](0103-integrations.md) says what integrations are. Open was who reads them, how servers
with self-signed certificates are trusted, and how delivered values live next to entered ones.

## Decision

- **The app reads sources**, not the probe: the credentials are encrypted with `APP_SECRET`, which
  the probe must not have ([ADR 0105](0105-probe.md)). The app therefore has to reach them.
- **Certificates are pinned.** The user compares and accepts the SHA-256 fingerprint; the connection
  is compared with it before anything is sent. Verification is never switched off.
- **Objects are stored as the source says them** (`source_objects`); assignment is a column there.
- **Delivered values are computed from the objects** on reading where possible (status, metrics,
  lease addresses). Only placement and cluster membership are written onto devices, because
  dependencies and causes rest on them; these fields are refused from the user while delivered.

## Consequences

- A source in a network only the probe reaches can't be read yet.
- A source forgetting something never removes what a person entered.
- A renewed self-signed certificate has to be accepted again. The stored credential stays for that,
  and for going back to normal verification, as long as the address stays. It is asked for again
  when a verified source gets pinned.
