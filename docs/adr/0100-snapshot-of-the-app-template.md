# 0100 — Start from a snapshot of the app template

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

The author's other self-hosted apps share a private template: accounts with 2FA, workspaces, a
self-updating Docker deployment with signed images, CI and a demo instance. Those apps keep the
template as a git remote and merge its updates.

Ratatosk needs the same foundation but is not part of that suite. It differs on purpose: English
only, its own look, its own way of working. Merging template updates would conflict with these
differences again and again.

## Decision

Ratatosk starts from a one-time copy of the template at commit
`389b1a93cf9e11b906ac492e057ebe603b5cd158` (December 2026), without its history and without a link
to it.

ADRs 0001–0099 came with that copy and keep their numbers, because code comments refer to them.
Ratatosk's own decisions start at 0100.

## Consequences

- Ratatosk can change anything in the foundation without asking what other apps need.
- Fixes in the template don't arrive by themselves. Security fixes to sign-in, sessions, the
  updater and image signing have to be ported by hand; the commit above is the point to compare
  from.
