# Ratatosk

Self-hosted documentation and monitoring for one's own infrastructure: hardware, devices, networks,
services, storage, and whether any of it is broken.
Start with `docs/vision.md` (hard requirements), `GLOSSARY.md` (the terms, used exactly like that)
and `docs/architecture.md`.

## Commands

- `pnpm test` · `pnpm typecheck` · `pnpm check` (Biome; `pnpm fix` to autofix): run all three before finishing a change
- `pnpm demo`: complete instance with demo data per worktree, no Docker (`--reset` reseeds);
  for UI work and screenshots see `docs/agents/ui-review.md`
- `pnpm dev`: server :3000 + web :5173 (needs a PostgreSQL, `pnpm db:up` with Docker, and `.env`)
- `pnpm --filter @ratatosk/server db:generate --name <name>` after editing `apps/server/src/db/schema.ts`

pnpm comes via Corepack (`corepack pnpm …` if the global pnpm is a different version).

## Workflow

Details: `docs/development.md#workflow`.

- Every change is a branch and a pull request. Merge it yourself once CI is green.
- **Exception: these wait for the owner's review**, even when green: sign-in and sessions
  (`apps/server/src/auth`), the updater (`apps/updater`), image signing and the CI jobs that publish,
  the Docker socket or privileges in `compose.yaml`, and how stored credentials are encrypted or used.
- Planned work is in Leeroy (MCP server `leeroy`), area Ratatosk (`RAT-12`). Set an item to
  `In Progress` when you start and to `Done` (issues: `Resolved`) once the pull request is merged;
  the title of the pull request ends with the identifier (`… (RAT-12)`).
- Features need no separate refinement. Ask when something is really unclear.
- Work with parallel agents only when asked to.

## Rules

- The server runs `.ts` directly via Node type stripping: erasable syntax only (no `enum`,
  parameter properties, `namespace`), relative imports end in `.ts`.
- Pure domain logic goes into `packages/core`; integrations take an injected `fetch`, only read, and are
  tested without network (ADR 0103).
- The workspace is the boundary of all data (ADR 0027): tables belong to one via a cascading
  `NOT NULL` foreign key (`db/schema.test.ts` checks), routes under `/workspaces/:workspaceId/…` go
  through `requireWorkspaceRole`, and every id from the client is checked against that workspace.
- Infrastructure config via env; everything user-facing (credentials, schedules, URLs) via UI + database.
- The UI is English only, texts directly in the components (ADR 0101). Dates via `apps/web/src/format.ts`.
- UI with Mantine components and CSS modules; no Tailwind or other utility-class CSS. Look:
  `docs/design.md`.
- **The repository is public.** Demo data, tests, docs and screenshots use invented hosts, the domains
  `example.com`/`example.org` and documentation address ranges, never the owner's real infrastructure.
- Update the docs in `docs/` together with behaviour changes; hard-to-reverse decisions get an ADR
  (`docs/adr/`, from 0100).
- `main` is deployed (image `edge`): never edit a migration that is on `main`.
