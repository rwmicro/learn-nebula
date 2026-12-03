# syntax=docker/dockerfile:1.19
#
# Runtime image for the self-hosted deploy. The static export (out/) and the RAG
# chunks (data/rag-chunks.json) are built in CI *before* this image — see
# .github/workflows/docker.yml — so this Dockerfile only packages the pre-built
# site plus the Node (Hono) server. It never clones the notes vault or pulls Git
# LFS; that all happens in the Actions runner where git-lfs is available.

########################  deps  ########################
# Pinned by digest (multi-arch index); Dependabot (.github/dependabot.yml)
# proposes the new digest when the tag moves.
FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS deps
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
# Toolchain so better-sqlite3 can compile if no prebuilt binary matches.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# --prod skips next/react/eslint/…; onlyBuiltDependencies (pnpm-workspace.yaml)
# lets better-sqlite3's native build run under pnpm 10. pnpm-workspace.yaml
# must be copied in: without it pnpm sees no `overrides` at all and refuses
# --frozen-lockfile with ERR_PNPM_LOCKFILE_CONFIG_MISMATCH against the
# overrides recorded in pnpm-lock.yaml.
RUN pnpm install --prod --frozen-lockfile

########################  server  ########################
# Compile the TypeScript server once, at image build: plain `node` at start-up
# (no tsx transpiling into a cache dir), which is what lets the container run
# with a read-only root filesystem. node_modules stay external (resolved from
# /app/node_modules at runtime), so native better-sqlite3 and Shiki's WASM load
# exactly as before; only server/, lib/ and messages/ get bundled.
FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS server
WORKDIR /app
COPY package.json tsconfig.json ./
COPY server ./server
COPY lib ./lib
COPY messages ./messages
RUN npx -y esbuild@0.28.1 server/index.ts --bundle --platform=node --format=esm \
      --target=node22 --packages=external --outfile=build/server/index.mjs

########################  runtime  ########################
FROM node:25-bookworm-slim@sha256:81db02c4b671288a03915da9534dbd54f96d0e7c24d80ccc54f5b36b2e684370 AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8085 \
    STATIC_DIR=/app/out \
    DB_PATH=/data/comments.db \
    RAG_CHUNKS=/app/data/rag-chunks.json \
    RAG_VECTORS=/data/rag-vectors.json \
    BUILD_INFO=/app/data/build-info.json \
    VAULT_HEALTH=/app/data/vault-health.json \
    PREREQ_SUGGESTIONS=/app/data/prereq-suggestions.json \
    FACTS_TO_CHECK=/app/data/facts-to-check.json \
    CONTENT_MANIFEST=/app/data/content-manifest.json
# The runtime only runs `node build/server/index.mjs`: the base image's npm,
# npx and corepack are never used here, only scanned (their bundled deps are
# most of the CVEs Trivy reports on node images) and available to an attacker.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

# The static export in layers, steadiest first. A note edit used to change the
# one `COPY out` layer, so every rebuild sent the whole ~1 GB (Anki decks,
# pronunciation clips, PDFs, engine and ONNX runtime) to the Pi again, which
# saturated its disk for minutes while it pulled. COPY's cache key is the files'
# content, not their mtime, so with the gha cache an unchanged folder keeps its
# layer digest and the Pi reuses it. They come before everything that changes
# on each build (build-info.json, the server bundle): a changed layer
# invalidates every layer after it. Each folder must exist in out/ (docker.yml
# creates the optional ones); the rest of out/ is copied last, below.
COPY out/engine ./out/engine
COPY out/ort ./out/ort
COPY out/katex ./out/katex
COPY out/anki ./out/anki
COPY out/vault ./out/vault

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
# The compiled server (stage above); messages/ are bundled into it.
COPY --from=server /app/build/server ./build/server
COPY schema ./schema
COPY data/rag-chunks.json ./data/rag-chunks.json
# Build-time reports read by the admin-only /api/admin/* endpoints
# (scripts/build-info.mjs, scripts/vault-health.ts, scripts/prereq-suggestions.ts,
# scripts/facts-to-check.ts), and the content manifest the progress-sync coins
# are checked against (scripts/build-content-manifest.ts; without it the server
# pays for any slug a client sends) — kept out of out/ so the static server
# never exposes them.
COPY data/build-info.json data/vault-health.json data/prereq-suggestions.json data/facts-to-check.json data/content-manifest.json ./data/
# --exclude needs dockerfile syntax 1.19+ (first line).
COPY --exclude=engine --exclude=ort --exclude=katex --exclude=anki --exclude=vault out ./out

# /data holds the SQLite comments DB and the embedded-vector cache — mount it so
# comments and the (slow first-run) RAG index survive restarts. Owned by the
# unprivileged `node` user (uid 1000, shipped in the base image) so the server
# can write it after we drop root; a fresh named volume inherits this ownership.
RUN mkdir -p /data && chown -R node:node /data
VOLUME ["/data"]

# Drop privileges: the server only ever reads /app and writes /data.
USER node

EXPOSE 8085

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8085)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Writes only to /data, so it runs with `read_only: true` (+ a tmpfs /tmp).
CMD ["node", "build/server/index.mjs"]
