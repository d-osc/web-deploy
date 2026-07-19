/**
 * SvelteKit SSR Dockerfile factory. Assumes `@sveltejs/adapter-node` (the
 * default Node adapter — other adapters like static, vercel, cloudflare
 * would each need their own factory).
 *
 * Conventions:
 *   • `npm run build` runs `vite build` + `svelte-kit sync`, produces
 *     `build/` containing `index.js` (server entry), `client/` (browser
 *     bundle), and static assets.
 *   • Runtime: `node build/index.js` starts the SSR server.
 *   • adapter-node reads `PORT` env var (defaults to 3000). We set PORT=4000.
 *
 * CRITICAL: SvelteKit's CSRF protection requires `ORIGIN` env var to match
 * the public URL users hit. If unset, form submissions + fetch calls fail
 * with 403 "Cross-site POST form submissions are forbidden". Users MUST set
 * ORIGIN via the env-var UI to their stable URL (https://<slug>.<apps-domain>).
 *
 * Engine support:
 *   • node — default, runs `node build/index.js`.
 *   • bun  — oven/bun:1-alpine runtime, runs `bun build/index.js`. Bun runs
 *            adapter-node output unchanged.
 *   • deno — denoland/deno runtime. Requires the project to ship a deno.json
 *            with `build` + `start` tasks (user must configure adapter-auto
 *            with a deno-compatible preset, OR write a custom adapter).
 *            Power-user mode — most SvelteKit projects stay on adapter-node
 *            and use the bun/node branches. Deno runs `deno task start`
 *            which the user must define.
 */
import { DEFAULT_ENGINE_VERSION, type Engine } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';
import { writeWrapperLines } from './start-wrapper.ts';

export function sveltekitDockerfile(engine: Engine = 'node', version?: string): string {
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

# Build. adapter-node produces build/index.js + build/client/.
RUN bun run build

${writeWrapperLines()}

ENV NODE_ENV=production
ENV PORT=4000
# ORIGIN must be set per-project via the env-var UI — SvelteKit requires
# it for CSRF protection. Leaving unset breaks POST/fetch in production.
# ENV ORIGIN=https://your-app.example.com

EXPOSE 4000

CMD ["/usr/local/bin/start-wrapper.sh", "bun", "run", "build/index.js"]
`;
  }

  if (engine === 'deno') {
    const v = version ?? DEFAULT_ENGINE_VERSION.deno;
    // Requires the project to ship a deno.json with `build` + `start` tasks.
    // SvelteKit doesn't ship an official deno adapter; users who pick deno
    // must configure adapter-auto + a deno-compatible preset themselves.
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
# ORIGIN must be set per-project via the env-var UI — SvelteKit requires
# it for CSRF protection. Leaving unset breaks POST/fetch in production.
# ENV ORIGIN=https://your-app.example.com

EXPOSE 4000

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

# Build. adapter-node produces build/index.js + build/client/.
RUN npm run build

${writeWrapperLines()}

ENV NODE_ENV=production
ENV PORT=4000
# ORIGIN must be set per-project via the env-var UI — SvelteKit requires
# it for CSRF protection. Leaving unset breaks POST/fetch in production.
# ENV ORIGIN=https://your-app.example.com

EXPOSE 4000

CMD ["/usr/local/bin/start-wrapper.sh", "node", "build/index.js"]
`;
}
