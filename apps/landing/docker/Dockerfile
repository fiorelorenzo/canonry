# syntax=docker/dockerfile:1
#
# Multi-stage build for apps/landing, built from the MONOREPO ROOT as its context, same
# shape as docker/Dockerfile (the app's): fetch the pnpm store from the lockfile, install
# offline filtered to `landing...` (the landing and the workspace packages it depends on,
# @canonry/tokens, with @canonry/map once it depends on it, and nothing of apps/web), build, then a runtime image carrying
# only production dependencies, the adapter-node output and the landing's migrations.
#
# Build with, from the repo root:
#   docker build -f apps/landing/docker/Dockerfile \
#     --build-arg APP_VERSION=$(git describe --tags --always) \
#     --build-arg APP_COMMIT=$(git rev-parse --short HEAD) \
#     -t canonry-landing .
#
# The same image runs both services of apps/landing/docker/deploy/compose.deploy.yml:
# `landing` (the default CMD) and the one-shot `migrate` (`node scripts/migrate.mjs`).

ARG NODE_VERSION=26.15.0

# ---- base: pinned Node + pnpm, nothing else -------------------------------
FROM node:${NODE_VERSION}-alpine AS base
RUN npm install -g pnpm@11.6.0
WORKDIR /app

# ---- fetch: populate the pnpm content-addressable store from the lockfile alone, so
# this layer only invalidates when the lockfile or workspace config change, never on
# application source. pnpm-workspace.yaml comes along because it carries
# minimumReleaseAgeExclude and allowBuilds, which the install policy checks need.
FROM base AS fetch
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch

# ---- build: workspace install filtered to the landing and what it depends on (offline,
# from the fetched store), then build. The workspace packages it takes (@canonry/tokens, a
# stylesheet and one TypeScript module, and @canonry/map) are source that Vite inlines, so
# there is nothing to build ahead of the app.
FROM base AS build
COPY --from=fetch /root/.local/share/pnpm/store /root/.local/share/pnpm/store
COPY . .
RUN pnpm install --offline --frozen-lockfile --filter 'landing...'

ARG APP_VERSION=0.0.0-dev
ARG APP_COMMIT=unknown
ENV APP_VERSION=${APP_VERSION} \
	APP_COMMIT=${APP_COMMIT}

RUN pnpm --filter landing build

# ---- deploy: prune apps/landing to its production dependency graph only. --legacy is
# required because the workspace has no inject-workspace-packages config; CI=true
# because `deploy --prod` re-runs a production install that refuses to purge the modules
# directory without a TTY, and a docker build has none.
FROM build AS deploy
RUN CI=true pnpm --filter landing deploy --prod --legacy /deploy

# ---- runtime: the shipped image -------------------------------------------
FROM node:${NODE_VERSION}-alpine AS runtime
RUN addgroup -S canonry && adduser -S canonry -G canonry
WORKDIR /app

ARG APP_VERSION=0.0.0-dev
ARG APP_COMMIT=unknown
# Baked in at build time, not read from the runtime environment: the deploy health gate
# compares the *served* version against the built artifact, which only means something
# if it cannot be overridden by whatever .env happens to be mounted at boot.
ENV APP_VERSION=${APP_VERSION} \
	APP_COMMIT=${APP_COMMIT} \
	NODE_ENV=production \
	PORT=5195

COPY --from=deploy --chown=canonry:canonry /deploy/node_modules ./node_modules
COPY --from=build --chown=canonry:canonry /app/apps/landing/build ./build
COPY --from=build --chown=canonry:canonry /app/apps/landing/package.json ./package.json
# The migration entrypoint and its SQL, side by side as migrate.mjs expects
# (`<dirname>/../migrations`). Plain .mjs and plain .sql, the only dependency being
# `postgres`, which the landing already ships.
COPY --from=build --chown=canonry:canonry /app/apps/landing/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=build --chown=canonry:canonry /app/apps/landing/migrations ./migrations

USER canonry
EXPOSE 5195
CMD ["node", "build/index.js"]
