# 0117 — A source may exchange its credential for a token

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Integrations only send reading requests ([ADR 0103](0103-integrations.md)), so far all of them `GET`.
Tailscale's access tokens expire after 90 days at most and can do everything their user can. Its
OAuth clients don't expire and can be limited to reading devices, but have to be exchanged for a
token by a `POST`, which is valid for an hour. Tailscale notes each token in the audit log.

## Decision

- **The token request is the only `POST`** an integration sends (`requestToken` in
  `integrations/common.ts`). It changes nothing in the other system.
- **Only OAuth clients** are supported for Tailscale, not access tokens.
- **Tokens are kept in memory** until shortly before they expire, by client and secret, and never
  stored. One that is refused is replaced once.

## Consequences

- Nobody has to renew a credential every 90 days, and the stored one can only read.
- The audit log of the tailnet gets an entry an hour, and one after each restart.
- After scopes are removed from a client, it may take up to an hour until Ratatosk notices.
