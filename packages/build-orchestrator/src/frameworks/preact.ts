/**
 * Preact SPA Dockerfile factory. Handles pure Preact + Vite projects
 * (preact + @preact/preset-vite) and preact-cli projects that ship a Vite
 * build under the hood.
 *
 * Conventions:
 *   • `npm run build` (wraps `vite build` or `preact build`) outputs to
 *     `/app/dist/` for Vite-based templates, or `/app/build/` for preact-cli.
 *   • Standard SPA layout — index.html + assets/ in the output dir.
 *
 * Output dir detection: find index.html under /app/build or /app/dist, then
 * normalize to /app/_spa-out/ for the runtime stage. Same find-pattern as
 * react.ts (covers both Vite + preact-cli output locations).
 *
 * Nginx SPA fallback included so preact-router works on refresh.
 *
 * Engine support: build stage is engine-aware via the shared engineBuildStage
 * helper. node/bun work for any Preact project. deno requires deno.json with
 * a `build` task.
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function preactDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

RUN OUTDIR=$(find /app -maxdepth 2 -type f -name index.html \\
    \\( -path '*/dist/*' -o -path '*/build/*' \\) \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
