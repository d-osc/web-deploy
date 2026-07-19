/**
 * Nuxt 3 SSR Dockerfile factory. Builds the app via `nuxi build`, runs via
 * `node .output/server/index.mjs`. Single-stage keeps things simple; image
 * size is ~180 MB with full node_modules.
 *
 * Conventions:
 *   • `npm run build` wraps `nuxt build` → outputs `.output/` directory
 *     containing server (`server/index.mjs`) + client assets (`public/`).
 *   • `npm run start` typically wraps `node .output/server/index.mjs` for
 *     production. We bypass the script indirection and call node directly
 *     so engine swaps (bun/deno) need only change the binary name.
 *
 * Port: Nuxt respects `PORT` env var (also `NUXT_PORT`/`HOST`). We set
 * PORT=4000 + install the start-wrapper so apps that bind elsewhere still
 * get bridged. Most Nuxt apps honor PORT and bind 4000 directly — wrapper
 * is a safety net.
 *
 * Engine support:
 *   • node — default, canonical Nuxt deploy.
 *   • bun  — oven/bun:1-alpine runtime. Nuxt's Nitro engine supports Bun
 *            natively (smaller image, faster cold start).
 *   • deno — denoland/deno runtime. Requires the project to ship a deno.json
 *            with `build` + `start` tasks (Nitro's deno-server preset
 *            produces a deno-compatible entry). Power-user mode — most Nuxt
 *            projects don't have deno.json set up and will get a clear
 *            error from `deno task`.
 *
 * Public URL: Nuxt reads `NUXT_PUBLIC_SITE_URL` (or runtimeConfig) for
 * absolute URLs (sitemaps, OG tags). Users set this via the env-var UI.
 */
import { DEFAULT_ENGINE_VERSION, type Engine } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';
import { writeWrapperLines } from './start-wrapper.ts';

export function nuxtDockerfile(engine: Engine = 'node', version?: string): string {
  if (engine === 'bun') {
    const v = version ?? DEFAULT_ENGINE_VERSION.bun;
    return `FROM ${engineImage('bun', v)}
WORKDIR /app

COPY package*.json bun.lock* ./
RUN if [ -f bun.lockb ] || [ -f bun.lock ]; then \\
      bun install --frozen-lockfile; \\
    else \\
      bun install; \\
    fi

COPY . .

# Build via Nuxt's Nitro engine. Output: .output/server/index.mjs.
RUN bun run build

${writeWrapperLines()}

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

# Bun can run the .mjs server entry directly.
CMD ["/usr/local/bin/start-wrapper.sh", "bun", ".output/server/index.mjs"]
`;
  }

  if (engine === 'deno') {
    const v = version ?? DEFAULT_ENGINE_VERSION.deno;
    // Requires the project to ship a deno.json with `build` + `start` tasks.
    // Nitro's `deno-server` preset produces a deno-compatible entry under
    // .output/server/index.ts — `deno task start` typically wraps
    // `deno run --allow-net .output/server/index.ts`.
    const image = engineImage('deno', v);
    return `FROM ${image} AS build
WORKDIR /app
COPY . .
RUN deno task build

FROM ${image}
WORKDIR /app
COPY --from=build /app /app

${writeWrapperLines()}

ENV PORT=4000
EXPOSE 4000

# Assumes deno.json's start task runs the .output/server entry.
CMD ["/usr/local/bin/start-wrapper.sh", "deno", "task", "start"]
`;
  }

  // Default: node.
  const v = version ?? DEFAULT_ENGINE_VERSION.node;
  return `FROM ${engineImage('node', v)}
WORKDIR /app

COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install

COPY . .

# Build via Nuxt's Nitro engine. Output: .output/server/index.mjs.
RUN npm run build

${writeWrapperLines()}

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["/usr/local/bin/start-wrapper.sh", "node", ".output/server/index.mjs"]
`;
}
