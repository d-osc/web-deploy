/**
 * Angular SPA Dockerfile factory. Handles Angular CLI projects (Angular 2+
 * through latest). Angular's build output is more nested than other SPA
 * frameworks — the application builder (Angular 17+) writes to
 * `/app/dist/<project-name>/browser/`, while the older browser builder
 * writes to `/app/dist/<project-name>/`.
 *
 * Conventions:
 *   • `npm run build` wraps `ng build` (the standard Angular CLI command).
 *   • Output path is configurable in angular.json — we don't try to parse
 *     it; instead we find index.html anywhere under /app/dist and use its
 *     parent directory. Robust against project-name changes.
 *   • Production config: Angular CLI's `--configuration production` is the
 *     default for `ng build` in modern Angular; older versions set it via
 *     angular.json. We just call `npm run build` and trust the project's
 *     scripts.
 *
 * Nginx SPA fallback included so Angular Router works on refresh (Angular's
 * PathLocationStrategy — the default — needs this).
 *
 * Engine support: build stage is engine-aware via the shared engineBuildStage
 * helper. node is the canonical path (Angular CLI is node-only). bun works
 * (bun runs ng under the hood). deno requires deno.json with a `build` task —
 * unusual for Angular projects.
 *
 * Runtime is always nginx — the output is static.
 */
import type { Engine } from '@web-deploy/shared-types';
import { engineBuildStage, nginxServeTail } from './engine-build-stage.ts';

export function angularDockerfile(engine: Engine = 'node', version?: string): string {
  return `${engineBuildStage(engine, version)}

# Build. Angular's output dir is project-name-dependent:
#   /app/dist/<project>/browser/   (Angular 17+ application builder)
#   /app/dist/<project>/            (older browser builder)
# Find index.html anywhere under /app/dist and use its parent dir.
RUN OUTDIR=$(find /app/dist -type f -name index.html \\
    | head -n1 | xargs dirname) \\
    && mkdir -p /app/_spa-out \\
    && cp -r "\$OUTDIR"/. /app/_spa-out/

${nginxServeTail()}`;
}
