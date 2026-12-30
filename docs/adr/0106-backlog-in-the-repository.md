# 0106 — The backlog lives in the repository, for now

- **Status:** Superseded by [0112](0112-backlog-in-leeroy.md)
- **Date:** 2026-12-29

## Context

Planned work is going to be managed in Leeroy, the author's own task management app. Leeroy still
lacks a few features this project needs, so the list has to live somewhere else until then, in a form
that can be moved without retyping.

## Decision

One Markdown file per item in `docs/backlog/`, with front matter whose fields
and values are named like Leeroy's (type, status, priority, labels, milestone, blocked by). Items are
numbered `RTK-1`, `RTK-2`, … `pnpm backlog` prints the list.

## Consequences

- Items change in the same pull request as the code, and parallel branches rarely touch the same
  file.
- The migration is a script that reads the front matter. When it is done, the directory is deleted and
  this ADR superseded.
