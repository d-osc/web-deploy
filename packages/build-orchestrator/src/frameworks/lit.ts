/**
 * Lit SPA Dockerfile factory. Handles Vite-based Lit projects (lit +
 * @lit-labs/vite-plugin or similar) — output is a standard Vite SPA in
 * `/app/dist/`.
 *
 * Lit itself is just a web-components library (not a meta-framework), so
 * the build pipeline is whatever bundler the project chose. Vite is by far
 * the most common choice in the Lit ecosystem and ships a starter template
 * via `npm create vite@latest -- --template lit-ts`. This Dockerfile assumes
 * that shape; projects using Rollup/webpack directly still work as long as
 * `npm run build` produces a `dist/` containing index.html.
 *
 * Conventions:
 *   • `npm run build` (wraps `vite build`) outputs to `/app/dist/`
 *   • Standard Vite SPA layout — index.html + assets/ in dist/
 *
 * Output dir detection: find index.html under /app/dist, normalize to
 * /app/_spa-out/ for the runtime stage. Same pattern as svelte.ts.
 *
 * Nginx SPA fallback included so client-side routing works on refresh
 * (Lit projects commonly use @lit-labs/router or app-router).
 *
 * Engine support: build stage is engine-aware via the shared engineBuildStage
 * helper. node/bun work for any Lit project. deno requires deno.json with
 * a `build` task.
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function litDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

RUN OUTDIR=$(find /app -maxdepth 2 -type f -name index.html \\
    -path '*/dist/*' \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
