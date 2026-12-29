# syntax=docker/dockerfile:1

# Base images are pinned by digest (the tag is only for humans and Dependabot, which moves both),
# so what ends up in an image that runs as root on the host can't change under us (ADR 0025).
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
# Node 25+ no longer ships Corepack, so it is installed explicitly.
RUN npm install --global corepack && corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/probe/package.json apps/probe/
COPY apps/server/package.json apps/server/
COPY apps/updater/package.json apps/updater/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/

# --- Tools the updater needs -----------------------------------------------------
FROM docker:29-cli@sha256:cc8dfc3346c62e18fef4a763004e6a4a09edbe23c2796b5a531bc416fea27439 AS docker-cli
# cosign verifies the signature of every image the updater is about to use. Pinned by digest (the
# multi-arch index of the official image, itself signed by the Sigstore project), not downloaded
# by a script at build time. ci.yml signs with the same cosign release (cosign-release there).
FROM ghcr.io/sigstore/cosign/cosign:v3.1.7@sha256:14c59b6bf8c81a92558aef3628978860e0ca4997797cff8d1bb363d61266134d AS cosign

# --- Build the web app --------------------------------------------------------
FROM base AS web
RUN pnpm install --frozen-lockfile
# Only what the web build reads (it imports server types, which are erased), so a server-only
# change keeps this stage cached.
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/web apps/web
RUN pnpm --filter @ratatosk/web build

# --- Runtime ------------------------------------------------------------------
# The server runs its TypeScript sources directly (Node type stripping, ADR 0002),
# so there is no server build step. Workspace packages must stay outside
# node_modules for that to work, hence the plain workspace layout.
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST=/app/apps/web/dist
RUN pnpm install --prod --frozen-lockfile --filter "@ratatosk/server..." \
    && pnpm store prune
# Docker CLI + Compose and cosign for the updater service (same image, different command).
# Static binaries; the app process never uses them and has no Docker socket.
COPY --from=docker-cli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker-cli /usr/local/libexec/docker/cli-plugins/docker-compose \
     /usr/local/libexec/docker/cli-plugins/docker-compose
COPY --from=cosign /ko-app/cosign /usr/local/bin/cosign
COPY packages/core packages/core
COPY apps/updater apps/updater
COPY apps/probe apps/probe
COPY apps/server apps/server
COPY --from=web /app/apps/web/dist apps/web/dist

# Declared late so a new version doesn't invalidate the cached layers above.
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}
# History and release notes for the updater, written by CI (apps/updater/scripts/release-info.ts).
# Optional: package.json only makes the COPY succeed when there is no release-info.json.
COPY package.json release-info.json* /app/release/

# Ping checks: BusyBox's ping needs a raw socket, iputils' one works as an unprivileged user.
RUN apk add --no-cache iputils-ping
USER node
WORKDIR /app/apps/server
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
CMD ["node", "src/main.ts"]
