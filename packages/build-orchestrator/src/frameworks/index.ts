import type { Engine } from '@web-deploy/shared-types';
import { staticDockerfile } from './static.ts';
import { viteDockerfile } from './vite.ts';
import { elitDockerfile } from './elit.ts';
import { nextDockerfile } from './next.ts';
import { autoDockerfile } from './auto.ts';

/**
 * Options that only the `auto` framework Dockerfile consumes (custom
 * scripts editor picks). Legacy framework Dockerfiles (static/vite/elit/next)
 * have hard-coded build/start commands and ignore these.
 */
export interface DockerfileOptions {
  /**
   * Optional override for package.json's `scripts` field. When set, the
   * Dockerfile patches package.json before running npm ci/build.
   */
  customScripts?: Record<string, string>;
  /** Script name for the build step (default 'build'). Empty string = skip. */
  buildScript?: string;
  /**
   * Script name run AFTER the default install. Empty/undefined = no extra
   * install step (just the engine default: npm ci / bun install / none).
   */
  installScript?: string;
  /** Script name for the runtime entrypoint (default 'start'). */
  startScript?: string;
}

type DockerfileFn = (engine?: Engine, opts?: DockerfileOptions) => string;

/**
 * Registry of named, hand-written Dockerfiles per framework. Projects created
 * before "engine-as-primary-axis" carry one of these names and still get
 * their specialized Dockerfile (back-compat).
 *
 * Projects created after that change have framework='' (or 'auto') and
 * resolve through the `auto` entry below — engine becomes the only knob.
 */
const REGISTRY: Record<string, DockerfileFn> = {
  static: staticDockerfile,
  vite: viteDockerfile,
  elit: elitDockerfile,
  next: nextDockerfile,
  // Universal engine-based Dockerfile. Framework name 'auto' is what the
  // server stores on new projects; empty string is also routed here for
  // defense-in-depth (in case a project gets created with framework=''
  // via some legacy code path).
  auto: autoDockerfile,
};

/**
 * Resolve the Dockerfile for a framework × engine pair. Returns null for
 * completely unknown frameworks (caller surfaces the error).
 *
 * Empty/undefined framework resolves to `auto` (the universal engine path),
 * so callers don't need to special-case missing framework values.
 *
 * `opts` (customScripts/buildScript/startScript) is consumed only by the
 * auto framework Dockerfile — legacy frameworks accept it for type-uniformity
 * but ignore the values.
 */
export function getDockerfile(
  framework: string | undefined | null,
  engine: Engine = 'node',
  opts?: DockerfileOptions
): string | null {
  // Empty/undefined → auto path. Use `auto` explicitly so the rest of the
  // code (which logs/audits framework name) sees a stable string.
  const key = !framework ? 'auto' : framework;
  // Unknown-but-non-empty framework: try the registry, fall back to auto if
  // not found (rather than 400-ing) so users typing a typo still get a build.
  // The downside: a typo silently runs as a node app. Acceptable trade-off
  // given the framework field is going away from the UI anyway.
  const fn = REGISTRY[key] ?? autoDockerfile;
  return fn(engine, opts);
}

export function supportedFrameworks(): string[] {
  return Object.keys(REGISTRY);
}
