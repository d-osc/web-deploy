/**
 * Engine-aware build stage for static-output frameworks (react/vue/angular/
 * svelte/solid/preact/lit/astro/elit/vite). All these share the same shape:
 *
 *   1. Pick a base image matching the engine (node/bun/deno)
 *   2. Install deps using the engine's package manager
 *   3. Run the project's `build` script
 *
 * The output goes to wherever the framework's toolchain puts it (dist/,
 * build/, dist/<project>/, etc.). The caller handles finding + copying the
 * output to nginx's serve dir — engine-specific build steps end here.
 *
 * Why this matters: the runtime for these frameworks is always nginx (the
 * output is static HTML/JS/CSS, no JS runtime at serve time). But the BUILD
 * stage benefits from the user's chosen engine:
 *
 *   • engine=node — npm ci + npm run build (the canonical path)
 *   • engine=bun  — oven/bun:1-alpine + `bun install` + `bun run build`.
 *                   Bun runs npm scripts natively + resolves vite/webpack
 *                   under the hood, so the user's `build` script works
 *                   unchanged. Lockfile optional (we fall back to plain
 *                   `bun install` when no bun.lock* is present).
 *   • engine=deno — denoland/deno + `deno task build`. Requires the project
 *                   to ship a deno.json with a `build` task. Most SPA
 *                   projects don't have this; the build will fail with a
 *                   clear "Task 'build' not found" error, which is the
 *                   user's signal to add one or switch to node/bun.
 *
 * The caller passes the engine and gets back a string ending right after
 * the build RUN — caller then concatenates its framework-specific find +
 * copy + nginx serve lines.
 *
 * * Base image pinning: per-engine curated version (`ENGINE_VERSIONS` in
 * shared-types). Default = `DEFAULT_ENGINE_VERSION[engine]`. Caller passes
 * a specific version to override; factories substitute into the FROM tag.
 */
import { DEFAULT_ENGINE_VERSION, type Engine } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';

export function engineBuildStage(engine: Engine = 'node', version?: string): string {
  if (engine === 'bun') {
    const v = version ?? DEFAULT_ENGINE_VERSION.bun;
    return `# ─── Build stage (bun) ───────────────────────────────────────────────
FROM ${engineImage('bun', v)} AS build
WORKDIR /app

COPY package*.json bun.lock* ./
RUN if [ -f bun.lockb ] || [ -f bun.lock ]; then \\
      bun install --frozen-lockfile; \\
    else \\
      bun install; \\
    fi

COPY . .

RUN bun run build`;
  }
  if (engine === 'deno') {
    // 'latest' is a valid curated entry — passes through verbatim.
    const v = version ?? DEFAULT_ENGINE_VERSION.deno;
    return `# ─── Build stage (deno) ──────────────────────────────────────────────
FROM ${engineImage('deno', v)} AS build
WORKDIR /app

COPY . .

# Requires the project to ship a deno.json with a \`build\` task. Most SPA
# projects don't have one — the build will fail with a clear error message
# from \`deno task\`, which is the user's signal to add one or switch engine.
RUN deno task build`;
  }
  // Default: node.
  const v = version ?? DEFAULT_ENGINE_VERSION.node;
  return `# ─── Build stage (node) ──────────────────────────────────────────────
FROM ${engineImage('node', v)} AS build
WORKDIR /app

COPY package*.json ./
RUN npm ci --prefer-offline 2>/dev/null || npm install

COPY . .

RUN npm run build`;
}

/**
 * The nginx serve tail shared by every static-output framework. Takes the
 * build stage's normalized /app/_spa-out/ dir (caller is responsible for
 * copying build output there) and serves it on port 80 with SPA history
 * fallback so client-side routers (React Router, Vue Router, etc.) work on
 * hard refresh.
 *
 * Inline nginx config (printf'd) instead of a separate nginx.conf file
 * because we want zero external files in the Dockerfile — keeps the
 * factory self-contained and copy-paste-safe.
 */
export function nginxServeTail(): string {
  return `# ─── Runtime stage ─────────────────────────────────────────────────────
FROM nginx:1.27-alpine

# SPA fallback so client-side routing works on refresh.
RUN printf '%s\\n' \\
    'server {' \\
    '  listen 80;' \\
    '  server_name _;' \\
    '  root /usr/share/nginx/html;' \\
    '  index index.html;' \\
    '  location / {' \\
    '    try_files \$uri \$uri/ /index.html;' \\
    '  }' \\
    '}' \\
    > /etc/nginx/conf.d/default.conf

COPY --from=build /app/_spa-out /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
`;
}
