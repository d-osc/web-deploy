import type { Engine } from '@web-deploy/shared-types';
import { staticDockerfile } from './static.ts';
import { viteDockerfile } from './vite.ts';
import { elitDockerfile } from './elit.ts';
import { nextDockerfile } from './next.ts';
import { autoDockerfile } from './auto.ts';
import { pythonDockerfile } from './python.ts';
import { goDockerfile } from './go.ts';
import { rubyDockerfile } from './ruby.ts';
import { phpDockerfile } from './php.ts';
import { javaDockerfile } from './java.ts';
import { csharpDockerfile } from './csharp.ts';
import { elixirDockerfile } from './elixir.ts';
import { rustDockerfile } from './rust.ts';
import { zigDockerfile } from './zig.ts';
import { reactDockerfile } from './react.ts';
import { vueDockerfile } from './vue.ts';
import { angularDockerfile } from './angular.ts';
import { svelteDockerfile } from './svelte.ts';
import { solidDockerfile } from './solid.ts';
import { nuxtDockerfile } from './nuxt.ts';
import { sveltekitDockerfile } from './sveltekit.ts';
import { preactDockerfile } from './preact.ts';
import { litDockerfile } from './lit.ts';
import { astroDockerfile } from './astro.ts';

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

type DockerfileFn = (engine?: Engine, version?: string, opts?: DockerfileOptions) => string;

/**
 * Registry of named, hand-written Dockerfiles per framework. Projects created
 * before "engine-as-primary-axis" carry one of these names and still get
 * their specialized Dockerfile (back-compat).
 *
 * Projects created after that change have framework='' (or 'auto') and
 * resolve through the `auto` entry below — engine becomes the only knob.
 *
 * The registry also covers:
 *   • SPA frameworks (react/vue/angular/svelte/solid) — multi-stage build
 *     with nginx serving the static output.
 *   • SSR meta-frameworks (next/nuxt/sveltekit/remix) — Node.js runtime
 *     with framework-specific build + start commands.
 *   • Backend frameworks (nestjs/express/fastify/hono/adonis/elysia) —
 *     these all route to autoDockerfile (their npm scripts handle build +
 *     start). Listed here so the dashboard's supportedFrameworks matches
 *     what detection can return + what users can pick manually.
 */
const REGISTRY: Record<string, DockerfileFn> = {
  // Legacy named frameworks.
  static: staticDockerfile,
  vite: viteDockerfile,
  elit: elitDockerfile,
  next: nextDockerfile,
  // SPA frameworks (multi-stage build → nginx serve).
  react: reactDockerfile,
  vue: vueDockerfile,
  angular: angularDockerfile,
  svelte: svelteDockerfile,
  solid: solidDockerfile,
  preact: preactDockerfile,
  lit: litDockerfile,
  // SSR meta-frameworks (Node.js runtime).
  nuxt: nuxtDockerfile,
  sveltekit: sveltekitDockerfile,
  // Astro — grouped with SSR meta-frameworks on the type-level (it's
  // meta-framework-shaped) but v1 deploys its STATIC output via nginx like
  // an SPA. SSR-mode Astro (output: 'server') is out of scope for v1.
  astro: astroDockerfile,
  // Backend frameworks — informational labels. Route to auto (their npm
  // scripts handle everything). Listed so the framework picker shows them
  // + supportedFrameworks() returns them, but no Dockerfile specialization.
  nestjs: autoDockerfile,
  express: autoDockerfile,
  fastify: autoDockerfile,
  hono: autoDockerfile,
  adonis: autoDockerfile,
  elysia: autoDockerfile,
  remix: autoDockerfile,
  // Universal engine-based Dockerfile. Framework name 'auto' is what the
  // server stores on new projects; empty string is also routed here for
  // defense-in-depth (in case a project gets created with framework=''
  // via some legacy code path).
  auto: autoDockerfile,
};

/**
 * Resolve the Dockerfile for a framework × engine × version tuple. Returns
 * null for completely unknown frameworks (caller surfaces the error).
 *
 * Empty/undefined framework resolves to `auto` (the universal engine path),
 * so callers don't need to special-case missing framework values.
 *
 * Dispatch order:
 *   1. Non-JS engines (python/go/ruby/php/java/csharp/elixir) → per-language
 *      factory. These ignore `framework` entirely — non-JS v1 has no
 *      framework concept (Django vs Flask, Rails vs Sinatra, Phoenix vs
 *      Plug all share one Dockerfile; Procfile handles specialization).
 *      `version` is forwarded to the factory for image-tag substitution.
 *   2. JS engines (node/bun/deno) → framework registry. Legacy framework
 *      names (static/vite/elit/next) still get their specialized Dockerfile;
 *      empty/auto goes through `auto`, which branches on engine.
 *      `version` is forwarded for FROM-line substitution (e.g. node:22-alpine).
 *
 * `opts` (customScripts/buildScript/startScript) is consumed only by the
 * auto framework Dockerfile — legacy frameworks accept it for type-uniformity
 * but ignore the values.
 */
export function getDockerfile(
  framework: string | undefined | null,
  engine: Engine = 'node',
  version?: string,
  opts?: DockerfileOptions
): string | null {
  // Non-JS engines: 1:1 engine → factory mapping. The Procfile + per-
  // language default CMD handles app-shape variation (Flask vs Django,
  // Spring vs Quarkus, etc.) without a framework registry.
  switch (engine) {
    case 'python':
      return pythonDockerfile(version);
    case 'go':
      return goDockerfile(version);
    case 'ruby':
      return rubyDockerfile(version);
    case 'php':
      return phpDockerfile(version);
    case 'java':
      return javaDockerfile(version);
    case 'csharp':
      return csharpDockerfile(version);
    case 'elixir':
      return elixirDockerfile(version);
    case 'rust':
      return rustDockerfile(version);
    case 'zig':
      return zigDockerfile(version);
    default:
      // JS engines fall through to the framework registry.
      break;
  }

  // Empty/undefined → auto path. Use `auto` explicitly so the rest of the
  // code (which logs/audits framework name) sees a stable string.
  const key = !framework ? 'auto' : framework;
  // Unknown-but-non-empty framework: try the registry, fall back to auto if
  // not found (rather than 400-ing) so users typing a typo still get a build.
  // The downside: a typo silently runs as a node app. Acceptable trade-off
  // given the framework field is going away from the UI anyway.
  const fn = REGISTRY[key] ?? autoDockerfile;
  return fn(engine, version, opts);
}

export function supportedFrameworks(): string[] {
  return Object.keys(REGISTRY);
}
