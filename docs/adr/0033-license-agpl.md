# 0033 — License: AGPL-3.0-or-later, no CLA

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Ratatosk is a self-hosted web app: people run it on their own server and use it through a browser
without ever getting a copy. A permissive license or the GPL would let anyone run a modified version
as a service without giving anything back. The AGPL closes that gap (section 13). A hosted version by
the author should stay possible.

## Decision

- Ratatosk is licensed under the GNU Affero General Public License, version 3 or any later version
  (`AGPL-3.0-or-later`). `LICENSE` holds the unmodified text, `package.json` files declare it,
  source files get no headers.
- **No contributor license agreement.** Contributions are accepted under the same license, and their
  authors keep the copyright.
- Name and logo are not covered by the license.

## Consequences

- No dependency under a license that isn't compatible with the AGPL (GPL-2.0-only, SSPL,
  "Commons Clause" and other source-available licenses). `pnpm -r licenses list --prod` shows them.
  Bundled assets (fonts, icons, images) need a compatible license, and their origin is noted next to
  them.
- Offering the code under another license as well is easy while all of it comes from one author. With
  outside contributions it needs their consent.
- The UI should link the source of the running version, together with the license.
