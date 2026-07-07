/**
 * Svelte SPA Dockerfile factory. Handles pure Svelte + Vite projects
 * (svelte + @sveltejs/vite-plugin-svelte). NOT for SvelteKit projects —
 * SvelteKit is detected separately (sveltekit.ts) because it needs SSR
 * runtime support.
 *
 * Conventions:
 *   • `npm run build` (wraps `vite build`) outputs to `/app/dist/`
 *   • Standard Vite SPA layout — index.html + assets/ in dist/
 *
 * Output dir detection: find index.html under /app/dist and normalize to
 * /app/_spa-out/ for the runtime stage. Same pattern as vue.ts.
 *
 * Nginx SPA fallback included so svelte-spa-router works on refresh.
 *
 * Engine support: build stage is engine-aware via the shared engineBuildStage
 * helper. node/bun work for any Svelte + Vite project. deno requires
 * deno.json with a `build` task.
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function svelteDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

RUN OUTDIR=$(find /app -maxdepth 2 -type f -name index.html \\
    -path '*/dist/*' \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
