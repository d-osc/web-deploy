/**
 * Vue SPA Dockerfile factory. Handles Vue CLI (`@vue/cli-service`) and
 * Vite-based Vue projects — both produce a static `index.html` + JS/CSS
 * bundle that needs nginx serving.
 *
 * Conventions:
 *   • Vue CLI: `npm run build` (vue-cli-service build) → `/app/dist/`
 *   • Vite Vue (`@vitejs/plugin-vue`): `npm run build` → `/app/dist/`
 *   • Nuxt is NOT routed here — detected separately and deployed via SSR
 *     (see nuxt.ts). Detection rule in detect-framework.ts checks `nuxt`
 *     dep before `vue` dep.
 *
 * Output dir is always `dist/` for both Vue toolchains — simpler than
 * React.ts (which has to choose between CRA's `build/` and Vite's `dist/`).
 * We still detect at build time for robustness against user overrides.
 *
 * Nginx SPA fallback included so Vue Router history mode works on refresh
 * (hash mode doesn't need this but it's harmless).
 *
 * Engine support: build stage is engine-aware via the shared
 * engineBuildStage helper. node/bun work for any Vue project. deno
 * requires the project to ship a deno.json with a `build` task.
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function vueDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

# Build. Vue CLI + Vite both output to /app/dist by convention. Find the
# index.html and normalize to /app/_spa-out/ for the runtime stage.
RUN OUTDIR=$(find /app -maxdepth 2 -type f -name index.html \\
    -path '*/dist/*' \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
