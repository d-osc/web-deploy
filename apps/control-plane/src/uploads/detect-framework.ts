/**
 * Framework detection from package.json deps + file markers. Used by:
 *   • zip-uploads route — after extracting zip's central directory + reading
 *     root package.json, run detection so the dashboard pre-selects the
 *     right framework in the create-project form.
 *   • git-scan (inspectGitRepo) — same role, file list comes from a shallow
 *     git clone walk + the root package.json from disk.
 *
 * Priority is "first match wins" so callers don't need to sort. Order
 * matters: SSR meta-frameworks (Next/Nuxt/SvelteKit/Remix) are checked
 * BEFORE their underlying view libraries — Next.js depends on React, but
 * should detect as 'next' not 'react'.
 *
 * Returns null when no rule matches. Callers fall back to 'auto' (the
 * universal engine Dockerfile) — null is preserved as a signal so the
 * dashboard can show "Couldn't detect framework — pick one".
 *
 * NOTE: framework detection only runs for JS engines (node/bun/deno). For
 * non-JS engines (python/go/ruby/etc.), the framework concept doesn't apply
 * — per-language Dockerfile factories ignore framework entirely.
 */

import type { Framework } from '@web-deploy/shared-types';

/**
 * Parsed package.json. Loose typing — we only read top-level dep maps.
 */
type Pkg = {
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  peerDependencies?: Record<string, unknown>;
} | null;

/**
 * True when `name` appears in any of the package's dep maps. Covers regular
 * deps, devDeps, and peerDeps — framework CLIs (e.g. @nestjs/cli, @angular/cli)
 * typically land in devDependencies, runtime libs (express, react) in deps.
 */
function hasDep(pkg: Pkg, name: string): boolean {
  if (!pkg) return false;
  return (
    (pkg.dependencies?.[name] !== undefined) ||
    (pkg.devDependencies?.[name] !== undefined) ||
    (pkg.peerDependencies?.[name] !== undefined)
  );
}

/**
 * Detection rules. Order = priority; first matching rule wins.
 *
 * SSR meta-frameworks first (they all depend on a view lib that would
 * otherwise falsely match later rules — Next deps include react, Nuxt deps
 * include vue, SvelteKit deps include svelte, Remix deps include react).
 * Then backend frameworks (informational labels, but check before SPA in
 * case a backend framework also vendors a UI lib). Then Elit. Then SPA
 * frameworks (the "leaf" view libraries).
 */
const RULES: ReadonlyArray<{ framework: Framework; match: (pkg: Pkg, files: string[]) => boolean }> = [
  // ─── SSR meta-frameworks ────────────────────────────────────────────────
  // All five produce a Node.js server (or static-exportable). Build + start
  // commands vary, so each has its own Dockerfile factory.
  { framework: 'next',      match: (p) => hasDep(p, 'next') },
  { framework: 'nuxt',      match: (p) => hasDep(p, 'nuxt') },
  { framework: 'sveltekit', match: (p) => hasDep(p, '@sveltejs/kit') },
  { framework: 'remix',     match: (p) => hasDep(p, '@remix-run/dev') || hasDep(p, '@remix-run/node') },
  // Astro — checked before SPA leaf libs because Astro projects commonly
  // bundle React/Vue/Svelte integrations (@astrojs/react, @astrojs/vue,
  // etc.) and would falsely detect as the integration's underlying lib.
  // Static output by default (dist/); SSR via @astrojs/node is out of
  // scope for v1 — the v1 Dockerfile serves the static build via nginx.
  { framework: 'astro',     match: (p) => hasDep(p, 'astro') },

  // ─── Backend frameworks (informational; route to auto.ts) ───────────────
  // Listed here so the dashboard shows the framework name, but they all
  // work via the universal npm-start Dockerfile. Order: more specific
  // (Nest, Adonis, Elysia) before generic (Fastify, Hono, Express) — a
  // Nest app that happens to also depend on express should detect as Nest.
  { framework: 'nestjs',    match: (p) => hasDep(p, '@nestjs/core') },
  { framework: 'adonis',    match: (p) => hasDep(p, '@adonisjs/core') },
  { framework: 'elysia',    match: (p) => hasDep(p, 'elysia') },
  { framework: 'fastify',   match: (p) => hasDep(p, 'fastify') },
  { framework: 'hono',      match: (p) => hasDep(p, 'hono') },
  { framework: 'express',   match: (p) => hasDep(p, 'express') },

  // ─── Elit ───────────────────────────────────────────────────────────────
  // Detect via dep OR elit.config.ts file presence (some Elit projects
  // don't list elit in deps if they install globally — but they always
  // ship a config file).
  {
    framework: 'elit',
    match: (p, f) =>
      hasDep(p, 'elit') ||
      f.some((x) => x === 'elit.config.ts' || x === 'elit.config.js'),
  },

  // ─── SPA frameworks ─────────────────────────────────────────────────────
  // Leaf view libraries. Check after SSR variants so a Next.js project
  // (which depends on react) detects as 'next', not 'react'.
  //
  // React requires BOTH react + react-dom — preact-only projects (which
  // have react as an alias) won't falsely match.
  { framework: 'solid',     match: (p) => hasDep(p, 'solid-js') },
  { framework: 'angular',   match: (p) => hasDep(p, '@angular/core') },
  { framework: 'svelte',    match: (p) => hasDep(p, 'svelte') },
  { framework: 'vue',       match: (p) => hasDep(p, 'vue') },
  {
    framework: 'react',
    match: (p) => hasDep(p, 'react') && hasDep(p, 'react-dom'),
  },
  // Preact — checked after react so react+react-dom projects detect as
  // react (the canonical runtime). Pure preact projects (no react-dom)
  // fall through to this rule. Preact+preact-compat aliases don't list
  // react-dom so this rule wins for them.
  { framework: 'preact',    match: (p) => hasDep(p, 'preact') },
  // Lit — web components library. Standalone, doesn't conflict with any
  // other rule. Vite-based Lit projects output to dist/ same as svelte.
  { framework: 'lit',       match: (p) => hasDep(p, 'lit') },
];

/**
 * Detect the most-likely framework from a parsed package.json + file list.
 * Returns null when no rule matches (caller falls back to 'auto').
 *
 * Examples:
 *   detectFramework({ dependencies: { next: '14.0.0', react: '18' } }, [])
 *     → 'next' (NOT 'react' — SSR meta-framework wins)
 *   detectFramework({ dependencies: { express: '4' } }, [])
 *     → 'express'
 *   detectFramework({ dependencies: { vue: '3' } }, [])
 *     → 'vue'
 *   detectFramework(null, [])
 *     → null
 */
export function detectFramework(
  pkg: Pkg,
  files: string[]
): Framework | null {
  for (const rule of RULES) {
    if (rule.match(pkg, files)) return rule.framework;
  }
  return null;
}

/**
 * Convenience: list of supported frameworks for the dashboard's framework
 * picker + for the public /api/config response (supportedFrameworks field).
 *
 * Order: 'auto' first, then SSR meta-frameworks, then backend, then SPA,
 * then legacy. Mirrors the user-facing grouping in the dashboard.
 */
export const SUPPORTED_FRAMEWORKS: readonly Framework[] = [
  'auto',
  // SSR meta-frameworks
  'next', 'nuxt', 'sveltekit', 'remix', 'astro',
  // Backend
  'nestjs', 'express', 'fastify', 'hono', 'adonis', 'elysia',
  // SPA
  'react', 'vue', 'angular', 'svelte', 'solid', 'preact', 'lit',
  // Legacy
  'elit', 'vite', 'static',
];
