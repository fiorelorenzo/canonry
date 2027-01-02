# syntax=docker/dockerfile:1.9
#
# The sound worker (LOR-2292): Stable Audio 3's CPU runner, driven by a small Node process from
# @canonry/db that takes renders off a queue. No weights are in the image.
#
# Build from the repo root:
#   docker build -f docker/sound/Dockerfile -t canonry-sound .

ARG NODE_VERSION=26.15.0
# The runner (MIT) at one commit of Stability's repository.
ARG RUNNER_COMMIT=4007b6f2987bcb760626c2b4ae3e3541753984e9
# The revision of the weights the licence files belong to, as src/sound-worker/weights.ts pins.
ARG WEIGHTS=https://huggingface.co/stabilityai/stable-audio-3-optimized/resolve/30cb2644da54bfa63275d1bc7f1fa67fc718680f

FROM node:${NODE_VERSION}-trixie-slim AS build
RUN npm install -g pnpm@11.6.0
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile
RUN pnpm --filter @canonry/db build
RUN CI=true pnpm --filter @canonry/db deploy --prod --legacy /deploy-db

FROM alpine/git:v2.49.1 AS runner
ARG RUNNER_COMMIT
RUN git init -q /src && cd /src \
	&& git fetch -q --depth 1 https://github.com/Stability-AI/stable-audio-3.git "$RUNNER_COMMIT" \
	&& git checkout -q FETCH_HEAD

FROM python:3.12-slim-trixie
ARG WEIGHTS
RUN pip install --no-cache-dir ai-edge-litert==2.2.0 numpy==2.3.5 sentencepiece==0.2.3
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 && rm -rf /var/lib/apt/lists/*
RUN groupadd -r sound && useradd -r -g sound sound
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=runner /src/optimized/tflite/scripts /sa3/scripts
COPY --from=runner /src/optimized/tflite/models /sa3/models
COPY --from=runner /src/LICENSE /sa3/licences/LICENSE_RUNNER
ADD --chmod=644 --checksum=sha256:d6f6b1a4dce5c852bd6d7d9482d002baf0ccdb71e662250b73be9eec8764ee8d ${WEIGHTS}/LICENSE.md /sa3/licences/LICENSE_STABILITY.md
ADD --chmod=644 --checksum=sha256:e77acc0d3163bb7534675045c584b4d04b387b529239fc4b3647da0a01ba4745 ${WEIGHTS}/LICENSE_GEMMA.md /sa3/licences/LICENSE_GEMMA.md
COPY docker/sound/NOTICE /sa3/licences/NOTICE
COPY --from=build /deploy-db/dist /app/dist
COPY --from=build /deploy-db/node_modules /app/node_modules
COPY --from=build /deploy-db/package.json /app/package.json
# The volume mounted here takes this ownership when it is new.
RUN mkdir -p /sa3/models/tflite && chown sound:sound /sa3/models/tflite
WORKDIR /app
USER sound
CMD ["node", "dist/sound-worker/main.js"]
