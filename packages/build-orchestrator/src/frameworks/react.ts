/**
 * React SPA Dockerfile factory. Handles both Create React App (CRA) and
 * Vite-based React projects — both produce a static `index.html` + JS/CSS
 * bundle that needs nginx serving.
 *
 * Conventions:
 *   • CRA (`react-scripts`): `npm run build` outputs to `/app/build/`
 *   • Vite (`vite` + `@vitejs/plugin-react`): `npm run build` outputs to
 *     `/app/dist/`
 *   • Both call the script `build` — so we don't need to fork the command.
 *
 * Output dir detection: at the end of the build stage, find the directory
 * containing index.html (maxdepth 2 covers both `/app/build/` and
 * `/app/dist/`) and normalize it to `/app/_spa-out/`. Runtime stage copies
 * the normalized path — keeps the COPY line framework-agnostic.
 *
 * Nginx SPA fallback: writes a custom server block that does
 * `try_files $uri /index.html` so client-side routes (React Router, TanStack
 * Router) work on refresh. Without this, hitting /users/123 returns 404
 * because nginx looks for a literal file at that path.
 *
 * Engine support: build stage is engine-aware via the shared
 * engineBuildStage helper. node/bun work for any React project (CRA or
 * Vite). deno requires the project to ship a deno.json with a `build` task
 * — most React projects don't, and the build will fail with a clear error
 * from `deno task` if missing.
 *
 * Runtime is always nginx — the output is static, no JS engine at serve time.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function reactDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

# Build stage produces /app/build (CRA) or /app/dist (Vite). Find whichever
# has index.html (maxdepth=2 covers /app/<dir>/index.html) and normalize
# to /app/_spa-out/ so the runtime stage's COPY line stays generic.
RUN OUTDIR=$(find /app -maxdepth 2 -type f -name index.html \\
    \\( -path '*/build/*' -o -path '*/dist/*' \\) \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
