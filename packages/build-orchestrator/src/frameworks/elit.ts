/**
 * Elit Dockerfile factory. Engine-aware build via the shared engineBuildStage
 * helper. Build always produces static output (`/app/dist/`), served by nginx.
 *
 * Engine support:
 *   • node — default. `npm run build` typically wraps `elit build` (npx).
 *   • bun  — oven/bun:1-alpine. `bun run build` resolves scripts.build from
 *            package.json (same script the user already has).
 *   • deno — denoland/deno. `deno task build` runs whatever the project's
 *            deno.json defines (users who pick deno are expected to write
 *            their own task that wraps elit's build).
 *
 * Runtime is always nginx — Elit apps are static after build.
 *
 * The build stage in engineBuildStage runs the user's `build` script via the
 * engine-appropriate runner; for node that's `npm run build`, for bun it's
 * `bun run build`, for deno it's `deno task build`. Elit's CLI is invoked
 * through whichever script the project declares — typically `elit build` or
 * `npx elit build`. The Dockerfile doesn't care which exact command runs as
 * long as the result lands in `/app/dist/`.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function elitDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

# Elit outputs to /app/dist. Normalize to /app/_spa-out for the runtime stage.
RUN if [ -d /app/dist ]; then \\
      mkdir -p /app/_spa-out && \\
      cp -r /app/dist/. /app/_spa-out/; \\
    fi

${nginxServeTail()}`;
}
