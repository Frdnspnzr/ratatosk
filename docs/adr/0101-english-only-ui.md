# 0101 — English only, no translation layer

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

The template ships a German and English UI with i18next. Ratatosk is a technical tool. Its
vocabulary (host, switch, lease, volume) is English in practice, and translated terms make it harder
to match what the UI says with what Proxmox, a router or a manual says.

## Decision

The UI is English only. Texts are written directly in the components; i18next is removed. Dates and
numbers are formatted in one place (`apps/web/src/format.ts`) with a fixed locale, `en-GB`:
day-month order and a 24-hour clock.

This replaces the i18n part of [ADR 0008](0008-web-stack.md).

## Consequences

- Less code and no keys between a text and the place it appears.
- Adding a language later means extracting every text again. That is accepted.
