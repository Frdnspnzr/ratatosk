# 0112 — The backlog lives in Leeroy

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

[0106](0106-backlog-in-the-repository.md) kept planned work in the repository until Leeroy, the
owner's task management app, had what this project needs. It has now.

## Decision

Planned work is managed in Leeroy, in the area Ratatosk (`RAT`). The files in the repository and the
script that listed them are gone. Numbers were kept: `RTK-12` in older commits and pull requests is
`RAT-12`.

## Consequences

- The status of an item is set in Leeroy, no longer by the pull request that does the work.
- The backlog is not public. Contributors see what is planned only as far as issues and pull requests
  say so, and a change needs no item.
