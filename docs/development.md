# Development

## Prerequisites

- Node.js ≥ 24 (see `.node-version`)
- pnpm via Corepack: `corepack enable` (version pinned in `package.json` → `packageManager`)
- PostgreSQL's server binaries for `pnpm demo` (see [Demo instance](#demo-instance)), or Docker
  for `pnpm db:up` (or any PostgreSQL ≥ 16) for `pnpm dev`

## Setup

```sh
pnpm install
cp .env.example .env
pnpm db:up          # PostgreSQL on localhost:5432 (compose.dev.yaml)
pnpm dev            # server on :3000 (auto-restarts), web on http://localhost:5173
```

The Vite dev server proxies `/api` to the server (and sends `Origin: http://localhost:3000`, which
the server's CSRF check requires — keep `APP_URL` at that value in development; open the app at
`http://localhost:5173`, the browser's `Sec-Fetch-Site: same-origin` passes the check). Copy the
setup token from the server log or use your configured `SETUP_TOKEN`. The first account you create
in a fresh development database becomes the instance owner.

## Commands

| Command                                                    | What it does                                    |
| ---------------------------------------------------------- | ----------------------------------------------- |
| `pnpm dev`                                                 | server + web in watch mode                      |
| `pnpm test`                                                | all unit tests (Vitest, all workspaces)         |
| `pnpm typecheck`                                           | `tsc` in every workspace                        |
| `pnpm check` / `pnpm fix`                                  | Biome lint + format check / autofix             |
| `pnpm build`                                               | production build of the web app                 |
| `pnpm --filter @ratatosk/server db:generate --name <name>` | generate a migration from `schema.ts`           |
| `pnpm --filter @ratatosk/server db:migrate`                | apply migrations (also happens on server start) |
| `pnpm db:up` / `pnpm db:down`                              | start / stop the dev database                   |
| `pnpm demo` / `pnpm demo --reset`                          | complete instance with demo data, see below     |

## Demo instance

`pnpm demo` starts a complete instance with realistic demo data, for looking at the UI, design
feedback and screenshots. It needs no Docker and no `.env`, only PostgreSQL's server binaries
(macOS: `brew install postgresql@18`; Debian/Ubuntu: `postgresql-18`; elsewhere set `PG_BIN` to
the directory with `pg_ctl`). Each checkout or worktree gets its own database cluster in
`.local/demo/` and its own ports, so several demos run side by side:

```sh
pnpm demo           # first run: creates the database and seeds it (~20 s), then starts
pnpm demo --reset   # throw the data away and seed afresh, relative to today
pnpm demo --stop    # stop a database left running (e.g. after the terminal was closed)
```

It prints the address, `http://<worktree>.localhost:<port>` (browsers resolve every
`*.localhost` name to this machine; the per-worktree host name keeps the login cookies of
parallel demos apart). Log in as `demo@example.com` / `demo-demo-demo`; `sam@example.com` has the
same password and is an editor of the first workspace. Server and web app run in watch mode,
so code changes show up right away (the server restarts, Vite hot-reloads). Ctrl+C stops server,
web app and database.

The data ([`apps/server/src/demo/dataset.ts`](../apps/server/src/demo/dataset.ts)) is
deterministic and relative to the day it is seeded: the owner, two workspaces, a second member and
an open invitation; the app adds its domain data per workspace there. The seed
([`seed.ts`](../apps/server/src/demo/seed.ts)) goes through the API, so it follows the same
rules as the app; `seed.test.ts` keeps it working when the API changes. When the UI needs a state
the data doesn't show yet, extend the data set rather than clicking it together.

Homebrew's `postgresql@18` bottle may expect its files under `share/postgresql@18` and
`lib/postgresql@18` while it installs them without the suffix (`initdb` then fails with
"postgres.bki does not exist" or "could not access file dict_snowball"). Link them:
`ln -s ../opt/postgresql@18/share/postgresql /opt/homebrew/share/postgresql@18` and
`ln -s ../opt/postgresql@18/lib/postgresql /opt/homebrew/lib/postgresql@18`.

For agents and the Orca review loop, see [agents/ui-review.md](agents/ui-review.md).

## CI

CI runs `check` (with the migration check), `typecheck`, `test`, `build`, and two end-to-end
tests on every push and PR, as parallel jobs. [`.github/e2e/app.sh`](../.github/e2e/app.sh) starts
server, updater and probe from the sources (no image; run it locally with `pnpm db:up`) and checks the
first start: owner sign-up, first workspace, updater reachable, probe connected.
[`.github/e2e/update.sh`](../.github/e2e/update.sh) needs images: `compose.yaml` with image v1,
update to v2 via the admin API, then to v3 on the Dev channel. Pull requests build only the amd64 images for the end-to-end test; the multi-arch image is
built and pushed only for `main` and releases, once all jobs are green. Every push to `main`
publishes the `edge` image (Dev channel), which a real installation may run, so **`main` is
always deployable**: work on branches, merge when green. Releases for the Stable and Beta channels
are cut separately ([releasing.md](operations/releasing.md)). Give pull requests user-facing
titles and a `type:` label (or `skip-changelog`), because they become the release
notes ([releasing.md](operations/releasing.md#release-notes)).

Jobs run on GitHub-hosted runners (`ubuntu-latest`) unless the repository variable `RUNS_ON`
names others, as JSON: `gh variable set RUNS_ON --body '["self-hosted","Linux","X64"]'`. A
self-hosted runner needs Docker (service container, image builds), `bash`, `git`, `jq` and `gh`;
only use one for a private repository, so no untrusted fork code runs on it. Runners of a personal
account belong to one repository each; an organization can share one runner between its apps.

## Workflow

**Planning.** Planned work is in Leeroy, the owner's task management app, in the area Ratatosk
with the key `RAT` ([ADR 0112](adr/0112-backlog-in-leeroy.md)); agents reach it through the MCP
server `leeroy`. An item is not required: what can be done right away may exist as a pull request
alone. Small things found on the way get their own item or pull request instead of growing the
current change.

- Types: Task (features carry the label `Feature`), Issue (something doesn't work as intended),
  Epic.
- Milestones are versions, each one installable and usable; `later` holds what is not planned for a
  version yet.
- What has to be finished first is a _blocked by_ relation.
- The description says what is missing and why, then the acceptance criteria. Findings go under
  `## Notes`.

**From change to merge.**

1. Branch off `main`, named after the item if there is one (`feat/rat-12-device-list`).
2. Implement it with tests and docs ([Conventions](#conventions)); run `pnpm test`,
   `pnpm typecheck` and `pnpm check`. Set the item to `In Progress` when you start.
3. Open a pull request with a user-facing title ending with the identifier
   (`Show devices in one list (RAT-12)`); it becomes a line in the release notes. The description
   says what changed and why. Label: a Task with the label `Feature` → `type: feature`, an Issue →
   `type: bug`, any other Task → `type: chore`, `type: documentation` or `type: security`, or
   `skip-changelog`.
4. Merge when CI is green (`gh pr checks`; right after opening, wait until the checks are listed).
   Then set the item to `Done` (issues: `Resolved`).

**Merging.** Whoever wrote the pull request, agents included, merges it once CI is green, except for
changes to these, which wait for the owner's review:

- sign-in, sessions and accounts (`apps/server/src/auth`),
- the updater (`apps/updater`, `update.sh`), image signing, and the CI jobs that publish images,
- the Docker socket or the privileges of a service in `compose.yaml`,
- how stored credentials are encrypted, read or sent.

**Decisions.** Ask when something is really unclear. Otherwise choose, write the choice into the pull
request, and record it as an ADR if it is hard to reverse.

## Conventions

- **TypeScript, erasable syntax only.** The server runs `.ts` directly with Node's type
  stripping: no `enum`, no parameter properties, no `namespace`; relative imports end in `.ts`.
  Use string unions or `as const` objects instead of enums.
- **Domain logic goes into `packages/core`** — pure functions, no I/O, thoroughly tested.
- **Schema changes** go through `schema.ts` → `db:generate`; commit the generated SQL. CI checks
  that a database on `main` or on any release can migrate to the branch's state
  (`apps/updater/scripts/check-migrations.ts`). It fails when a migration on `main` was edited or
  when a new one is older than an existing one: after rebasing onto newer migrations, regenerate
  yours (delete its SQL file and journal entry, `db:generate` again). Installations with real
  data run `edge`, so once a migration is on `main` it is **never edited
  or deleted** — fix mistakes with a new migration. Avoid destructive changes (dropping columns
  with data) without a data migration.
- **Tests** live next to the code (`*.test.ts`). External APIs are tested with an injected
  `fetch`; no network in unit tests. Server tests that touch the database use PGlite (PostgreSQL
  in WebAssembly, no Docker) with the real migration files: `createTestDatabase()` and
  `createTestApp()` from `apps/server/src/test/harness.ts`, then call the API through
  `app.request(...)` (`TestClient` keeps a cookie jar). Call `reset()` in `beforeEach`.
- **Supply chain** ([ADR 0025](adr/0025-signed-images-and-verified-updates.md)): every `uses:` in a
  workflow is pinned by full commit SHA with the version as a comment, every `FROM` in the
  `Dockerfile` by digest (Dependabot moves both; `apps/updater/src/supply-chain.test.ts` fails on
  anything else), and workflows start from `permissions: contents: read`: only the job that
  pushes and signs images gets `packages: write` and `id-token: write`. Resolve a tag to its
  **commit** (annotated tags!) before pinning, see
  [releasing.md](operations/releasing.md#pinned-dependencies-and-dependabot). Anything the
  updater runs or installs from a pulled image must come after the signature check. Tests inject a
  fake `ImageVerifier`; the real policy and cosign only run in CI on `main`.
- **Docs** are updated in the same change as the behaviour they describe. Hard-to-reverse
  decisions get an ADR in `docs/adr/`.
- **UI texts** are English and written directly in the components
  ([ADR 0101](adr/0101-english-only-ui.md)). Dates and numbers go through
  [`format.ts`](../apps/web/src/format.ts), never through `Intl` in a screen. Terms come from the
  [glossary](../GLOSSARY.md).
- **No real infrastructure.** The repository is public: demo data, tests, docs and screenshots use
  invented hosts, `example.com`/`example.org` and documentation address ranges.
- **UI components**: Mantine (components, theming, CSS modules), no Tailwind or other
  utility-class CSS; don't hand-roll what Mantine already offers.
