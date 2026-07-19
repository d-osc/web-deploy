/**
 * Language detection from project file markers. Used by:
 *   • zip-uploads route — after extracting the zip's central directory, run
 *     detection so the dashboard pre-selects the right language in the
 *     create-project form.
 *   • git-scan (inspectGitRepo) — same role, but the file list comes from a
 *     shallow git clone walk.
 *
 * Priority is "first match wins" so callers don't need to sort. Order
 * matters: package.json beats composer.json when a PHP project vendors JS
 * assets; requirements.txt beats everything for Python; etc.
 *
 * Returns null when no marker matches. Callers fall back to 'node' (the
 * historical default) — but null is preserved as a signal so dashboards can
 * show "Couldn't detect language — pick one".
 */

import type { Engine } from '@web-deploy/shared-types';

/**
 * Marker rules. Order = priority; first rule whose pattern matches a file
 * in the project root wins.
 *
 * Patterns are matched against the BASENAME of root-level paths only
 * (filename with no directory). Nested files (e.g. `frontend/package.json`)
 * are ignored to avoid false positives from vendored sub-projects. The
 * exception is .NET — .csproj/.sln/.fsproj can have any name, so we match
 * by extension.
 */
const MARKERS: ReadonlyArray<{ engine: Engine; test: (filename: string) => boolean }> = [
  // JS runtimes first — highest priority because Bun/Deno projects that
  // happen to vendor a Python script should still detect as JS.
  { engine: 'node', test: (f) => f === 'package.json' },
  { engine: 'deno', test: (f) => f === 'deno.json' || f === 'deno.jsonc' },
  { engine: 'bun', test: (f) => f === 'bun.lockb' || f === 'bun.lock' },
  // Non-JS interpreted languages.
  { engine: 'python', test: (f) => f === 'requirements.txt' || f === 'pyproject.toml' || f === 'Pipfile' },
  { engine: 'ruby', test: (f) => f === 'Gemfile' || f === 'Gemfile.lock' },
  { engine: 'php', test: (f) => f === 'composer.json' },
  { engine: 'elixir', test: (f) => f === 'mix.exs' },
  // Compiled languages.
  { engine: 'go', test: (f) => f === 'go.mod' },
  { engine: 'rust', test: (f) => f === 'Cargo.toml' },
  { engine: 'zig', test: (f) => f === 'build.zig' },
  { engine: 'java', test: (f) => f === 'pom.xml' || f === 'build.gradle' || f === 'build.gradle.kts' },
  { engine: 'csharp', test: (f) => f.endsWith('.csproj') || f.endsWith('.sln') || f.endsWith('.fsproj') },
];

/**
 * Detect the most-likely engine from a list of project-relative file paths.
 * Strips directory prefixes before matching so a marker file at any depth
 * (typically the root) is recognized. Returns null when no rule matches.
 *
 * The "any depth" is intentional — a git scan sometimes returns paths under
 * a wrapper folder when the repo wasn't zipped at the right level. For zip
 * uploads we look at the post-strip-prefix tree so this is moot; for git
 * we accept either shape.
 *
 * Examples:
 *   detectEngine(['package.json', 'src/index.ts']) → 'node'
 *   detectEngine(['requirements.txt', 'app.py'])   → 'python'
 *   detectEngine(['go.mod', 'main.go'])            → 'go'
 *   detectEngine(['MyApp.csproj', 'Program.cs'])   → 'csharp'
 *   detectEngine(['README.md'])                    → null
 */
export function detectEngine(paths: string[]): Engine | null {
  // Build a set of root-level basenames for exact-match rules, and a list
  // of all basenames for extension-match rules (.csproj etc).
  const rootBasenames = new Set<string>();
  const allBasenames: string[] = [];
  for (const p of paths) {
    const base = p.split('/').pop() ?? p;
    // Root-level only for the exact-match set: a path is "root-level" if it
    // has no '/' (e.g. "package.json") OR if its only '/' is a trailing
    // marker for a directory the project root lives at the zip strip-prefix.
    // For simplicity, treat anything at depth ≤ 1 as root-candidate. The
    // exact-match rule on rootBasenames is the strict check; allBasenames
    // covers the .csproj extension case.
    if (!p.includes('/') || p.indexOf('/') === p.length - 1) {
      rootBasenames.add(base);
    }
    allBasenames.push(base);
  }

  for (const rule of MARKERS) {
    // Exact-match against root basenames first.
    for (const b of rootBasenames) {
      if (rule.test(b)) return rule.engine;
    }
    // Fallback to extension match across all basenames (.csproj etc).
    if (rule === MARKERS[MARKERS.length - 1]) {
      // csharp rule is the only extension-based one; check allBasenames
      // so a project named `My.App.csproj` in a subfolder still detects.
      for (const b of allBasenames) {
        if (rule.test(b)) return rule.engine;
      }
    }
  }
  return null;
}

/**
 * Convenience: list of supported engines for the dashboard's language picker
 * + for the public /api/config response (supportedEngines field). Order
 * matches the priority order in MARKERS — JS first, then non-JS by usage
 * frequency.
 */
export const SUPPORTED_ENGINES: readonly Engine[] = [
  'node',
  'bun',
  'deno',
  'python',
  'go',
  'ruby',
  'php',
  'java',
  'csharp',
  'elixir',
  'rust',
  'zig',
];
