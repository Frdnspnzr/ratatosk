# 0116 — Notifications are derived from the current status, queued per channel

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Someone should hear when something breaks without looking at the dashboard. Rules differ between
places to send to (a phone for what is down, a mailbox for everything), messages must survive
restarts and unreachable servers, and a status that flips back and forth mustn't flood anybody.

## Decision

- **Independent channels.** Each has a kind and its own rules; there is no routing between them.
- **Rules look at the state, not at events.** Once a minute, each channel compares the status of
  everything (with the time it has had it, `thing_statuses.since`) with the problems it has already
  reported (`notification_problems`). A pure function in `packages/core` decides. New channels,
  newly selected statuses and restarts need no special case.
- **An outbox per channel** (`notification_messages`) holds finished messages until they are sent,
  oldest first, for at most 24 hours. A message is deleted after sending: after a crash it may
  arrive twice rather than not at all.
- **A kind is a module** with settings, form and sending. It gets a finished message and knows
  nothing about rules, statuses or the database.

## Consequences

- A status that appears and disappears between two runs is never reported; the accuracy is about a
  minute.
- A channel costs one status computation per workspace and minute, which is cheap at this size.
- A new kind adds a value to the `channel_kind` enum (a migration), a module and a form.
