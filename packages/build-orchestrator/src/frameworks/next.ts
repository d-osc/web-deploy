import { DEFAULT_ENGINE_VERSION, type Engine } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';

/**
 * Next.js Dockerfile, parameterized by JS runtime engine + version.
 *
 *   node — the canonical Next.js deploy: npm ci, npm run build, npm start on
 *          port 4000 (Next's NODE_ENV=production default is 3000; we expose
 *          4000 so it doesn't collide with the static-nginx pods).
 *   bun  — oven/bun. Bun runs Next.js via `bun run start`, which resolves
 *          whatever's in package.json#scripts.start (typically `next start`).
 *          Lockfile is `bun.lockb` or `bun.lock`; --frozen-lockfile makes CI
 *          fail on a stale lockfile instead of silently resolving.
 *   deno — denoland/deno. Deno can run Next.js only when the project ships
 *          a deno.json with `deno task` scripts that wrap next build/start
 *          (Deno's npm: specifier support is fine for resolutions, but we
 *          intentionally don't synthesize install steps here — power users
 *          who pick deno bring their own deno.json).
 *
 * Version: `version` arg substitutes into every FROM line's image tag. Default
 * = `DEFAULT_ENGINE_VERSION[engine]`. Caller validates against ENGINE_VERSIONS.
 *
 * Exposed port stays 4000 for all engines so the deploy orchestrator's
 * Service/Ingress stays uniform — engine is a build-time choice only.
 */
export function nextDockerfile(engine: Engine = 'node', version?: string): string {
  if (engine === 'bun') {
    const v = version ?? DEFAULT_ENGINE_VERSION.bun;
    const image = engineImage('bun', v);
    return `FROM ${image} AS build
WORKDIR /app
COPY package*.json bun.lock* ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM ${image}
WORKDIR /app
COPY --from=build /app /app
ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000
CMD ["bun", "run", "start"]
`;
  }
  if (engine === 'deno') {
    const v = version ?? DEFAULT_ENGINE_VERSION.deno;
    // Deno relies on the project shipping a deno.json with `build` + `start`
    // tasks. We don't run npm install at all here — Deno resolves npm:
    // specifiers on demand.
    const image = engineImage('deno', v);
    return `FROM ${image} AS build
WORKDIR /app
COPY . .
RUN deno task build

FROM ${image}
WORKDIR /app
COPY --from=build /app /app
ENV DENO_DEPLOYMENT_ID=production
ENV PORT=4000
EXPOSE 4000
CMD ["deno", "task", "start"]
`;
  }
  // Default: node.
  const v = version ?? DEFAULT_ENGINE_VERSION.node;
  return `FROM ${engineImage('node', v)}
WORKDIR /app
COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install
COPY . .
RUN npm run build
EXPOSE 4000
CMD ["npm", "start"]
`;
}
