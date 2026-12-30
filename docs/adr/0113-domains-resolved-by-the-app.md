# 0113 — Domains are resolved by the app and judged on reading

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A domain is right if it points where the thing it belongs to is now. Someone has to ask DNS, and the
answer has to be compared with what is documented, which changes independently of DNS. Checks are run
by the probe ([ADR 0108](0108-checks-run-by-the-probe.md)), because they ask things inside the
network; a DNS resolver can be asked from anywhere.

## Decision

- **The app asks**, not the probe. It works without a probe and needs no change to what the probe
  speaks. A resolver in the local network is reachable from the app's container.
- **What was found is stored, not the verdict.** The verdict is a pure function of the records and
  the expectation, computed on every read, so moving a service changes it at once.
- **A definite answer counts immediately**; there are no three attempts as with checks. No answer is
  Unknown, never Down.
- **Only owners** set up domains, since they choose a resolver the app sends requests to.

## Consequences

- A resolver only the probe can reach can't be asked.
- Right after a change of DNS or of a host, a domain can be Down until caches have caught up.
