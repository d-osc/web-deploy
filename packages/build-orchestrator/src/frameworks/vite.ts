/**
 * Vite Dockerfile (legacy). Engine-aware build via the shared
 * engineBuildStage helper. Output is always `/app/dist/`, served by nginx.
 *
 * Why this exists separately from the SPA factories (react/vue/etc.):
 * legacy — projects created before framework detection shipped carry
 * `framework: 'vite'` on disk. Detection now maps Vite projects to their
 * underlying view lib (react/vue/svelte/solid) so this Dockerfile is only
 * hit on back-compat paths. Functionally identical to the SPA factories.
 *
 * Engine support:
 *   • node — npm ci + npm run build (canonical).
 *   • bun  — oven/bun + bun run build.
 *   • deno — denoland/deno + deno task build (requires deno.json).
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function viteDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

# Vite outputs to /app/dist by convention. Normalize to /app/_spa-out.
RUN if [ -d /app/dist ]; then \\
      mkdir -p /app/_spa-out && \\
      cp -r /app/dist/. /app/_spa-out/; \\
    fi

${nginxServeTail()}`;
}
