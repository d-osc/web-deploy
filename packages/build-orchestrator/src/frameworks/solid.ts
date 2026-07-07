/**
 * SolidJS SPA Dockerfile factory. Handles Vite-based Solid projects
 * (solid-js + vite-plugin-solid). NOT for SolidStart — SolidStart is a
 * separate meta-framework with SSR; not in v1 scope.
 *
 * Conventions:
 *   • `npm run build` (wraps `vite build`) outputs to `/app/dist/`
 *   • Standard Vite SPA layout — index.html + assets/ in dist/
 *
 * Output dir detection: same pattern as svelte.ts / vue.ts.
 *
 * Nginx SPA fallback included so @solidjs/router works on refresh.
 *
 * Engine support: build stage is engine-aware via the shared engineBuildStage
 * helper. node/bun work for any Vite + Solid project. deno requires deno.json
 * with a `build` task.
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function solidDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

RUN OUTDIR=$(find /app -maxdepth 2 -type f -name index.html \\
    -path '*/dist/*' \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
