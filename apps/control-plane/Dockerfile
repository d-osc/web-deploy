# Container image for the web-deploy control-plane (API server + dashboard).
#
# ─── Runtime choice ──────────────────────────────────────────────────────
# Runs the server via `elit dev`. Reason: elit's standalone preview bundle
# (from `elit build-preview`) only serves static dashboard files — it doesn't
# mount the API on HTTP, and binds to ::1 only. The dev server is the only
# path that serves API + dashboard + WebSocket from one process today.
#
# The elit build pipeline is patched at npm install via postinstall (see
# scripts/patch-elit-build.mjs) so `elit build` / `elit build-preview` work
# for testing — they just don't produce a useful production runtime yet.
#
# Cost vs ideal: larger image (full source + node_modules at runtime, ~600 MB
# vs ~150 MB for a hypothetical bundled server), slower startup (TS transpile
# on cold hit). Acceptable for early-prod. Replace once elit ships a real
# server-bundle command, OR write a custom esbuild server entry.
#
# ─── Build context ──────────────────────────────────────────────────────
# Build from repo root so workspaces resolve:
#   docker build -t <tag> -f apps/control-plane/Dockerfile .
#
# ─── Runtime ────────────────────────────────────────────────────────────
# Port 4000 is the HTTP listener (matches elit.config.ts dev.port).
# /app/data is the persistent state (SQLite DB + uploaded zips). Mount a PVC.
#
# ─── Env vars ────────────────────────────────────────────────────────────
# All config is read from process.env at boot (see src/config.ts). The k8s
# Deployment feeds them in via an env-from-Secret ref. Required:
#   WEB_DEPLOY_JWT_SECRET         — JWT signing key
#   WEB_DEPLOY_ENV_SECRET         — AES-256 encryption key for OAuth tokens
#   OAUTH_REDIRECT_BASE           — https://<dashboard-domain> (CF Edge)
#   APPS_BASE_DOMAIN              — <apps-domain> (CF Tunnel wildcard rule)
# Optional:
#   OAUTH_*_CLIENT_ID/SECRET      — per-provider OAuth creds

# IMPORTANT: use a glibc base (bookworm-slim), NOT alpine. elit dev compiles the
# dashboard client (e.g. /src/main.ts) on the fly via the esbuild service, and
# that service subprocess deadlocks under alpine/musl (stdout pipe stops being
# drained → awaited build() never resolves → event loop parked on a futex → the
# whole server stops answering HTTP → blank dashboard + liveness kills). On
# glibc (Debian) it works fine. Verified: node:20-alpine hangs every page load;
# node:22-bookworm-slim serves main.ts in ~200ms.
FROM node:22-bookworm-slim

# git needed by some npm installs (elit/git-related deps).
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy workspace manifests first for layer caching. deploy-orchestrator is
# easy to miss — added when its absence broke the build.
COPY package.json package-lock.json* ./
COPY apps/control-plane/package.json ./apps/control-plane/
COPY apps/dashboard/package.json ./apps/dashboard/
COPY packages/shared-types/package.json ./packages/shared-types/
COPY packages/k8s-client/package.json ./packages/k8s-client/
COPY packages/build-orchestrator/package.json ./packages/build-orchestrator/
COPY packages/deploy-orchestrator/package.json ./packages/deploy-orchestrator/
COPY scripts/ ./scripts/

# Install all workspace deps. postinstall hook patches elit's broken regex
# (see scripts/patch-elit-build.mjs) so elit build works for testing.
RUN npm install

# Copy the rest of the source: tsconfig, elit config, app code, packages.
COPY tsconfig.json tsconfig.base.json elit.config.ts ./
COPY apps/ ./apps/
COPY packages/ ./packages/

# Persistent state directory — PVC mounts here in k8s.
RUN mkdir -p /app/data

# Run as non-root (node:22-bookworm-slim ships user `node` UID 1000). All of /app
# must be writable by that user — elit dev writes temp files to /app
# (.elit-config-*.mjs etc.) and the SQLite DB lives in /app/data.
RUN chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

USER node
VOLUME ["/app/data"]

# elit dev serves API + dashboard + WebSocket from one process. Bind 0.0.0.0
# so the k8s Service can reach it; --no-open skips the auto-browser-launch
# (irrelevant in a container).
CMD ["node_modules/.bin/elit", "dev", "--host", "0.0.0.0", "--port", "4000", "--no-open"]
