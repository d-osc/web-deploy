/**
 * Astro Dockerfile factory. v1 deploys Astro's STATIC output — `astro build`
 * produces `/app/dist/` containing the prerendered HTML + assets, which
 * nginx serves. This covers the default Astro output (`output: 'static'`,
 * the project-wide default if no `output` is set in astro.config.mjs).
 *
 * What's NOT supported in v1: Astro SSR mode (@astrojs/node produces
 * `dist/server/entry.mjs` which needs a Node runtime). An SSR-mode Astro
 * project will still build successfully but the resulting nginx container
 * will 404 on dynamic routes — the user should switch their astro.config
 * to `output: 'static'` (or `output: 'hybrid'` with all pages prerendered)
 * for v1. SSR support can come in a follow-up slice if users ask.
 *
 * Conventions:
 *   • `npm run build` (wraps `astro build`) outputs to `/app/dist/`
 *   • Layout depends on the integrations used — could be all-static
 *     (index.html + assets/) or partially-hybrid with some SSR pages.
 *     For v1 we treat it as fully static.
 *
 * No output-dir detection needed — Astro is opinionated about `dist/`.
 * The find-pattern is only a safety net for unusual configs.
 *
 * Nginx SPA fallback included so client-side routing (e.g. Astro's
 * client:only components using view transitions) works on refresh.
 *
 * Engine support: build stage is engine-aware via the shared engineBuildStage
 * helper. node/bun work for any Astro project. deno requires deno.json with
 * a `build` task — Astro 4+ has experimental deno support but most projects
 * stay on node.
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function astroDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

RUN OUTDIR=$(find /app -maxdepth 2 -type f -name index.html \\
    -path '*/dist/*' \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
