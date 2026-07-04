import type { Engine } from '@web-deploy/shared-types';

/**
 * Universal engine-based Dockerfile. Used when no specific framework is set
 * on the project — every project is treated as a runtime app whose build +
 * start commands are auto-detected from package.json (node/bun) or
 * deno.json (deno) by the package manager at build/run time.
 *
 * Why this exists: the framework registry (static/vite/elit/next) was too
 * prescriptive — users want to deploy any JS/TS framework, not just the four
 * we hand-coded Dockerfiles for. With engine as the primary axis, the
 * Dockerfile only needs to know which package manager to invoke:
 *
 *   node — npm ci (with npm install fallback), `npm run build --if-present`
 *          (so projects without a build step don't fail), `npm start`.
 *   bun  — oven/bun:1-alpine. Lockfile is optional: --frozen-lockfile when
 *          bun.lockb/lock exists, otherwise plain `bun install` (which would
 *          create one). Build runs only if package.json declares scripts.build
 *          (grep check; bun has no --if-present equivalent). Start via
 *          `bun run start` (resolves scripts.start from package.json).
 *   deno — denoland/deno. No install step (Deno resolves npm: specifiers on
 *          demand at task run). Skips a separate build task; `deno task start`
 *          is the only entrypoint — projects that need a build step should
 *          chain it inside their start task (or add a deno.json `preinstall`
 *          equivalent).
 *
 * All three expose port 4000 to keep the deploy orchestrator's containerPort
 * lookup uniform across engines. PORT=4000 is exported so apps that read
 * process.env.PORT (most do — Express, Fastify, Next, Vite preview, etc.)
 * listen on the right port without code changes.
 */
export function autoDockerfile(engine: Engine = 'node'): string {
  if (engine === 'bun') {
    return `FROM oven/bun:1-alpine
WORKDIR /app
COPY package*.json bun.lock* ./
RUN if [ -f bun.lockb ] || [ -f bun.lock ]; then \\
      bun install --frozen-lockfile; \\
    else \\
      bun install; \\
    fi
COPY . .
RUN sh -c 'if grep -q "\\"build\\"" package.json 2>/dev/null; then bun run build; fi'
ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000
CMD ["bun", "run", "start"]
`;
  }
  if (engine === 'deno') {
    return `FROM denoland/deno:latest
WORKDIR /app
COPY . .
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
RUN npm run build --if-present
ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000
CMD ["npm", "start"]
`;
}
