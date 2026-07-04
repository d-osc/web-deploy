import type { Engine } from '@web-deploy/shared-types';

/**
 * Next.js Dockerfile, parameterized by JS runtime engine.
 *
 *   node — the canonical Next.js deploy: npm ci, npm run build, npm start on
 *          port 4000 (Next's NODE_ENV=production default is 3000; we expose
 *          4000 so it doesn't collide with the static-nginx pods).
 *   bun  — oven/bun:1-alpine. Bun runs Next.js via `bun run start`, which
 *          resolves whatever's in package.json#scripts.start (typically
 *          `next start`). Lockfile is `bun.lockb` or `bun.lock`; --frozen-lockfile
 *          makes CI fail on a stale lockfile instead of silently resolving.
 *   deno — denoland/deno. Deno can run Next.js only when the project ships a
 *          deno.json with `deno task` scripts that wrap next build/start
 *          (Deno's npm: specifier support is fine for resolutions, but we
 *          intentionally don't synthesize install steps here — power users
 *          who pick deno bring their own deno.json).
 *
 * Exposed port stays 4000 for all engines so the deploy orchestrator's
 * Service/Ingress stays uniform — engine is a build-time choice only.
 */
export function nextDockerfile(engine: Engine = 'node'): string {
  if (engine === 'bun') {
    return `FROM oven/bun:1-alpine AS build
WORKDIR /app
COPY package*.json bun.lock* ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1-alpine
WORKDIR /app
COPY --from=build /app /app
ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000
CMD ["bun", "run", "start"]
`;
  }
  if (engine === 'deno') {
    // Deno relies on the project shipping a deno.json with `build` + `start`
    // tasks. We don't run npm install at all here — Deno resolves npm:
    // specifiers on demand.
    return `FROM denoland/deno:latest AS build
WORKDIR /app
COPY . .
RUN deno task build

FROM denoland/deno:latest
WORKDIR /app
COPY --from=build /app /app
ENV DENO_DEPLOYMENT_ID=production
ENV PORT=4000
EXPOSE 4000
CMD ["deno", "task", "start"]
`;
  }
  // Default: node.
  return `FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install
COPY . .
RUN npm run build
EXPOSE 4000
CMD ["npm", "start"]
`;
}
