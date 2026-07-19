import { DEFAULT_ENGINE_VERSION, type Engine } from '@web-deploy/shared-types';

export type JsEngine = Extract<Engine, 'node' | 'bun' | 'deno'>;
export type EngineImageVariant = 'build' | 'runtime';

/**
 * Resolve the private tier-1 engine image used by generated app images.
 *
 * Image layout (2-tier):
 *   1. <prefix>/engine-<engine>:<version>  — runtime + shared system tools
 *   2. <project repository>:<deployment>  — dependencies, build output, source
 *
 * ENGINE_IMAGE_PREFIX is useful when engine images live in a registry/project
 * different from deployment images. By default both live in the configured
 * Harbor project, so Kaniko can pull them with the existing harbor-push secret.
 */
export function engineImage(
  engine: Engine,
  version?: string,
  variant?: EngineImageVariant,
): string {
  const harborHost = process.env.HARBOR_HOST ?? 'harbor-core.harbor.svc.cluster.local:80';
  const harborProject = process.env.HARBOR_PROJECT ?? 'web-deploy';
  const prefix = (
    process.env.ENGINE_IMAGE_PREFIX ?? `${harborHost}/${harborProject}`
  ).replace(/\/$/, '');
  const resolvedVersion = version ?? DEFAULT_ENGINE_VERSION[engine];

  const suffix = variant ? `-${variant}` : '';
  return `${prefix}/engine-${engine}:${resolvedVersion}${suffix}`;
}
