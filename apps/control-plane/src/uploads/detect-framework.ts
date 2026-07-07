/**
 * Framework detection from package.json deps + file markers + per-language
 * dep manifests. Used by:
 *   • zip-uploads route — after extracting zip's central directory + reading
 *     root package.json + go.mod/pom.xml/Gemfile/mix.exs/*.csproj/etc., run
 *     detection so the dashboard pre-selects the right framework in the
 *     create-project form.
 *   • git-scan (inspectGitRepo) — same role, file list comes from a shallow
 *     git clone walk + the root manifests from disk.
 *
 * Priority is "first match wins" so callers don't need to sort. Order
 * matters in two dimensions:
 *   1. Cross-language: PHP → Python → Go → Java → Ruby → Elixir → C# → JS.
 *      Non-JS languages first so a project with both composer.json AND
 *      package.json (e.g. a Laravel app with a Vue build step) detects as
 *      the backend framework (Laravel), not the JS one (Vue).
 *   2. Within-language: SSR meta-frameworks (Next/Nuxt/SvelteKit/Remix) are
 *      checked BEFORE their underlying view libraries — Next.js depends on
 *      React, but should detect as 'next' not 'react'. See RULES_* arrays
 *      for per-language ordering rationale.
 *
 * Returns null when no rule matches. Callers fall back to 'auto' (the
 * universal engine Dockerfile) — null is preserved as a signal so the
 * dashboard can show "Couldn't detect framework — pick one".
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
 * Parsed composer.json. PHP's only dep map is `require` (plus `require-dev`
 * for test/code tools — frameworks always live in `require`).
 */
type ComposerPkg = {
  require?: Record<string, unknown>;
  'require-dev'?: Record<string, unknown>;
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
 * True when `name` appears in composer.json's `require` (the production dep
 * map). Frameworks are runtime deps in PHP — checking `require-dev` would
 * falsely match a project that only uses a framework for test fixtures.
 */
function hasComposerRequire(pkg: ComposerPkg, name: string): boolean {
  return pkg?.require?.[name] !== undefined;
}

/**
 * Parsed Python dependency names. Built by parsePythonDeps() from
 * requirements.txt + pyproject.toml text contents. Stored lowercased so
 * hasPythonDep() lookups can be case-insensitive without re-normalizing.
 *
 * Empty when neither file is present (e.g. a JS-only project) — caller
 * should still pass it through so Python rules iterate harmlessly.
 */
type PythonDeps = ReadonlySet<string>;

/**
 * Parse Python dependency manifests into a set of lowercased package names.
 * Two formats are handled:
 *
 *   • requirements.txt — one PEP 508 specifier per line. Strip comments +
 *     pip options (-r/-e/--index-url) + URL/git/file installs. Take the
 *     leading package-name run before any version specifier.
 *   • pyproject.toml — targeted regex extraction (no TOML library). Two
 *     shapes are recognized:
 *       - `[project] dependencies = ["name>=1.0", ...]`  (PEP 621)
 *       - `[tool.poetry.dependencies]` table with `name = "version"` rows
 *
 * Either input may be null (file absent in the project). Returns an empty
 * set when both are null. Doesn't throw on malformed input — unparsable
 * lines are silently skipped (matching composer.json's tolerance).
 *
 * Known limitations:
 *   • Optional dependency groups (`[project.optional-dependencies.dev]`,
 *     `extras`) are ignored — only the primary deps array matters for
 *     framework detection.
 *   • Environment markers (`; python_version<'3.12'`) are stripped, not
 *     evaluated. A 3.11 project with a 3.12-only dep would still detect
 *     that dep's framework. Acceptable for "what framework is this code"
 *     detection — version mismatches surface at build time.
 *   • Pipfile is NOT parsed. Pipfile is TOML too but pipenv is increasingly
 *     niche; requirements.txt + pyproject.toml cover the majority.
 */
export function parsePythonDeps(
  requirementsTxt: string | null,
  pyprojectToml: string | null
): PythonDeps {
  const deps = new Set<string>();

  if (requirementsTxt) {
    for (const rawLine of requirementsTxt.split(/\r?\n/)) {
      // Strip inline comments + leading/trailing whitespace. split('#') always
      // returns at least one element so [0] is safe.
      const line = rawLine.split('#')[0]!.trim();
      // Skip blank lines and pip options (-r, -e, --index-url, etc.).
      if (!line || line.startsWith('-')) continue;
      // Skip URL / git / file path installs (not package specs).
      if (/^(https?:|git\+|file:|\.?\.?[\\/])/.test(line)) continue;
      // Take leading package-name run before any version specifier
      // (=, <, >, !, ~), extras ([), env markers (;), or whitespace.
      const m = line.match(/^([a-zA-Z][a-zA-Z0-9_.-]*)/);
      // m[1] is always present when m matches (the regex's group 1 is
      // mandatory); the `!` is safe.
      if (m) deps.add(m[1]!.toLowerCase());
    }
  }

  if (pyprojectToml) {
    // [project] dependencies = ["...", "..."]  (PEP 621)
    // Match the array contents (non-greedy so we stop at the first ]).
    const projDepsMatch = pyprojectToml.match(/^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m);
    if (projDepsMatch) {
      // projDepsMatch[1] is the captured group — always defined when match
      // succeeds (group 1 is mandatory in the pattern above).
      for (const sm of projDepsMatch[1]!.matchAll(/["']([^"']+)["']/g)) {
        const name = extractPythonPkgName(sm[1]!);
        if (name) deps.add(name);
      }
    }

    // [tool.poetry.dependencies] table — name = "version" or name = { ... }
    // Match until the next [...] section header or end of file.
    const poetryMatch = pyprojectToml.match(/\[tool\.poetry\.dependencies\]([\s\S]*?)(?=\n\[|$)/);
    if (poetryMatch) {
      for (const line of poetryMatch[1]!.split(/\r?\n/)) {
        const m = line.match(/^\s*([a-zA-Z][a-zA-Z0-9_.-]*)\s*=/);
        // m[1] is always present when m matches.
        if (m && m[1]!.toLowerCase() !== 'python') {
          // `python = "^3.10"` is the Python version constraint, not a dep.
          deps.add(m[1]!.toLowerCase());
        }
      }
    }
  }

  return deps;
}

/**
 * Extract a Python package name from a PEP 508 specifier string like
 * `"django>=4.2"`, `'uvicorn[standard]>=0.20'`, `"fastapi ; python_version<'3.12'"`.
 * Strips env markers + extras, takes the leading name run. Returns null
 * when the input doesn't start with a valid name character.
 */
function extractPythonPkgName(spec: string): string | null {
  // Strip env markers (everything after ';') and extras (everything after '[').
  // Both split() calls return arrays with at least one element.
  const stripped = spec.split(';')[0]!.split('[')[0]!.trim();
  const m = stripped.match(/^([a-zA-Z][a-zA-Z0-9_.-]*)/);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * True when `name` appears in the parsed Python deps set. Case-sensitive
 * on the input — caller is responsible for lowercasing. All RULES_PYTHON
 * entries use lowercase names matching PyPI conventions.
 */
function hasPythonDep(deps: PythonDeps, name: string): boolean {
  return deps.has(name);
}

// ─── Go deps (go.mod) ──────────────────────────────────────────────────────

/**
 * Parsed Go module paths from go.mod's `require (...)` block. Stored
 * lowercased (Go module paths are case-sensitive but rule entries use
 * lowercase prefixes for `startsWith` comparisons).
 */
type GoDeps = ReadonlySet<string>;

/**
 * Parse go.mod for required module paths. Two shapes:
 *   • Block: `require (\n github.com/gin-gonic/gin v1.9.0 \n ... \n)`
 *   • Single line: `require github.com/foo/bar v1.0.0`
 *
 * Also captures replace-block targets since some projects pin forks. The
 * indirect-only dependencies (declared in `// indirect` blocks) ARE
 * included — a project that uses Gin has gin in its direct requires, but
 * we accept indirect matches too in case of unusual project structures.
 */
export function parseGoDeps(goMod: string | null): GoDeps {
  const deps = new Set<string>();
  if (!goMod) return deps;
  // Block form. Non-greedy so we stop at the closing paren. Multi-line DOTALL
  // via [\s\S] because go.mod has Unix + Windows newlines in the wild.
  const blockMatch = goMod.match(/require\s*\(([\s\S]*?)\)/);
  if (blockMatch) {
    for (const line of blockMatch[1]!.split(/\r?\n/)) {
      // Each entry: optional indent, module path, version, optional // indirect
      const m = line.match(/^\s*([^\s/][^\s]*)\s+v[\w.-]+/);
      if (m) deps.add(m[1]!.toLowerCase());
    }
  }
  // Single-line form: `require foo v1.0.0` (no parens).
  for (const m of goMod.matchAll(/^\s*require\s+([^\s/][^\s]*)\s+v[\w.-]+/gm)) {
    deps.add(m[1]!.toLowerCase());
  }
  return deps;
}

/**
 * True when any dep in the set starts with `prefix`. Used for Go because
 * module paths are full URLs (github.com/gin-gonic/gin) and a project may
 * pin a sub-path (github.com/gin-gonic/gin/render).
 *
 * Trailing slashes on `prefix` are stripped so callers can write either
 * 'github.com/gorilla' or 'github.com/gorilla/' interchangeably — important
 * for gorilla/gobuffalo style rules where the natural prefix ends in slash.
 */
function hasGoDepPrefix(deps: GoDeps, prefix: string): boolean {
  const p = prefix.toLowerCase().replace(/\/+$/, '');
  for (const d of deps) {
    if (d === p || d.startsWith(p + '/')) return true;
  }
  return false;
}

// ─── Java deps (pom.xml + build.gradle) ────────────────────────────────────

/**
 * Parsed Maven groupIds from pom.xml + Gradle coordinate strings. Lowercased.
 * Maven groupIds are case-sensitive but rule entries use lowercase prefixes.
 */
type JavaDeps = ReadonlySet<string>;

/**
 * Parse Maven's pom.xml `<groupId>` tags + Gradle's `implementation` lines
 * for group IDs. Either input may be null (file absent).
 *
 * Maven:
 *   <dependency>
 *     <groupId>org.springframework.boot</groupId>
 *     <artifactId>spring-boot-starter-web</artifactId>
 *   </dependency>
 *
 * Gradle (Groovy DSL): `implementation 'org.springframework.boot:spring-boot-starter-web:3.0.0'`
 * Gradle (Kotlin DSL):  `implementation(group = "org.springframework.boot", name = "spring-boot-starter-web")`
 *
 * We capture the group ID only — that's the language's stable identifier
 * (artifact names vary between spring-boot-starter-web, spring-boot-starter-data-jpa, etc.).
 */
export function parseJavaDeps(
  pomXml: string | null,
  buildGradle: string | null
): JavaDeps {
  const deps = new Set<string>();
  if (pomXml) {
    // Match every <groupId>X</groupId> regardless of nesting. pom.xml allows
    // <parent><groupId> for the parent POM's coordinates — those are also
    // relevant (Spring Boot projects inherit from spring-boot-starter-parent).
    for (const m of pomXml.matchAll(/<groupId>\s*([^<\s]+)\s*<\/groupId>/g)) {
      deps.add(m[1]!.toLowerCase());
    }
  }
  if (buildGradle) {
    // Groovy DSL: 'group:name:version' or "group:name:version"
    for (const m of buildGradle.matchAll(/["']([a-zA-Z][\w.-]*):[a-zA-Z][\w.-]*:[^"']+["']/g)) {
      deps.add(m[1]!.toLowerCase());
    }
    // Kotlin DSL: group = "..." (followed by name = "...")
    for (const m of buildGradle.matchAll(/group\s*=\s*["']([a-zA-Z][\w.-]*)["']/g)) {
      deps.add(m[1]!.toLowerCase());
    }
  }
  return deps;
}

/**
 * True when any dep starts with `prefix`. Maven groupIds are hierarchical
 * (org.springframework.boot.* all belong to Spring) — prefix match catches
 * all sub-modules with one rule.
 */
function hasJavaDepPrefix(deps: JavaDeps, prefix: string): boolean {
  const p = prefix.toLowerCase();
  for (const d of deps) {
    if (d === p || d.startsWith(p + '.')) return true;
  }
  return false;
}

// ─── Ruby deps (Gemfile) ───────────────────────────────────────────────────

/**
 * Parsed Ruby gem names from a Gemfile. Lowercased.
 */
type RubyDeps = ReadonlySet<string>;

/**
 * Parse a Gemfile for `gem 'name'` declarations. Captures the gem name only
 * (versions are after the comma — we don't need them).
 *
 *   gem 'rails', '~> 7.0'
 *   gem "sinatra"
 *   gem 'pg'
 *
 * Also recognizes `gem 'name', github: '...'` (version comes from git ref —
 * name is still the first quoted string).
 */
export function parseRubyDeps(gemfile: string | null): RubyDeps {
  const deps = new Set<string>();
  if (!gemfile) return deps;
  for (const m of gemfile.matchAll(/^\s*gem\s+['"]([^'"]+)['"]/gm)) {
    deps.add(m[1]!.toLowerCase());
  }
  return deps;
}

// ─── Elixir deps (mix.exs) ─────────────────────────────────────────────────

/**
 * Parsed Elixir dep atom names from mix.exs. Lowercased (without the leading
 * colon — bare names like 'phoenix', 'plug_cowboy').
 */
type ElixirDeps = ReadonlySet<string>;

/**
 * Parse mix.exs for the `{:atom, ...}` entries inside `defp deps do ... end`.
 * Atom names are bare identifiers; sub-packages like `phoenix_live_view`
 * are captured too (rule uses startsWith for plug_*).
 *
 *   defp deps do
 *     [
 *       {:phoenix, "~> 1.7"},
 *       {:phoenix_live_view, "~> 0.20"},
 *       {:plug_cowboy, "~> 2.5"}
 *     ]
 *   end
 *
 * If we can't find the deps block (unusual mix.exs shape), fall back to
 * matching `{:atom,` anywhere in the file — broader but still safe since
 * defp deps is the only place these tuples appear in practice.
 */
export function parseElixirDeps(mixExs: string | null): ElixirDeps {
  const deps = new Set<string>();
  if (!mixExs) return deps;
  const blockMatch = mixExs.match(/defp\s+deps\s+do\s*(\[[\s\S]*?\])\s*end/);
  const block = blockMatch ? blockMatch[1]! : mixExs;
  for (const m of block.matchAll(/\{:(\w+)/g)) {
    deps.add(m[1]!.toLowerCase());
  }
  return deps;
}

// ─── C# deps (*.csproj) ────────────────────────────────────────────────────

/**
 * Parsed PackageReference Include values from a *.csproj. Lowercased. C#
 * has only one manifest per project (the .csproj file), so callers pass
 * its raw text content.
 */
type CsharpDeps = ReadonlySet<string>;

/**
 * Parse a *.csproj's `<PackageReference Include="..." />` declarations.
 * Captures the package name only (version is in the optional Version attr).
 *
 *   <PackageReference Include="Microsoft.AspNetCore.App" />
 *   <PackageReference Include="Nancy" Version="2.0.0" />
 *
 * Also captures `<FrameworkReference Include="Microsoft.AspNetCore.App" />`
 * (the implicit framework ref pattern) since that's how ASP.NET Core is
 * referenced in modern .NET 6+ projects.
 */
export function parseCsharpDeps(csproj: string | null): CsharpDeps {
  const deps = new Set<string>();
  if (!csproj) return deps;
  for (const m of csproj.matchAll(/<(?:PackageReference|FrameworkReference)\s+Include=["']([^"']+)["']/g)) {
    deps.add(m[1]!.toLowerCase());
  }
  // Project SDK attribute — captures the project's template identity.
  // Examples: Microsoft.NET.Sdk.Web (plain ASP.NET),
  //           Microsoft.NET.Sdk.BlazorWebAssembly (Blazor WASM — needed for
  //               detection because the Blazor UI packages themselves often
  //               don't contain "blazor" in name),
  //           Microsoft.NET.Sdk.Worker (background service).
  const sdkMatch = csproj.match(/<Project\b[^>]*\sSdk=["']([^"']+)["']/i);
  if (sdkMatch) deps.add(sdkMatch[1]!.toLowerCase());
  return deps;
}

/**
 * True when any dep includes `needle` as a substring. Used for C# since
 * package names are dotted (microsoft.aspnetcore.signalr) and rule entries
 * match by keyword (signalr, blazor, orleans).
 */
function hasCsharpDepContaining(deps: CsharpDeps, needle: string): boolean {
  const n = needle.toLowerCase();
  for (const d of deps) {
    if (d.includes(n)) return true;
  }
  return false;
}

/**
 * True when any dep starts with `prefix`. Used for C# gRPC packages
 * (grpc.client, grpc.aspnetserver, etc.).
 */
function hasCsharpDepPrefix(deps: CsharpDeps, prefix: string): boolean {
  const p = prefix.toLowerCase();
  for (const d of deps) {
    if (d === p || d.startsWith(p + '.')) return true;
  }
  return false;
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
 * PHP detection rules. Order = priority; first matching rule wins.
 *
 * CMS apps (WordPress/Drupal/Joomla) first — many of these aren't composer-
 * managed at all (vanilla WordPress downloads), so the composer package
 * check is a fallback to the file marker. File markers (wp-config.php,
 * core/lib/Drupal.php, etc.) are the primary signal.
 *
 * Then Lumen before Laravel — both share `illuminate/*` components, but only
 * Lumen projects depend on `laravel/lumen-framework`, so checking Lumen
 * first avoids a Lumen project being mis-detected as Laravel.
 *
 * Then full-stack frameworks (Symfony, CodeIgniter, CakePHP, Yii, Laminas,
 * Phalcon, FuelPHP, Spiral). Then async (Swoole). Then microframeworks
 * (Mezzio, Slim, Flight, FatFree, Klein) — these are the leaf routing libs;
 * checked last so a project that happens to use Slim for routing but is
 * built on a larger framework still detects as the larger one.
 *
 * All matches check composer.json's `require` (production deps — see
 * hasComposerRequire) OR a file marker. WordPress/Drupal/Joomla commonly
 * aren't composer-managed, so the file marker is the primary signal there.
 */
const RULES_PHP: ReadonlyArray<{ framework: Framework; match: (composerPkg: ComposerPkg, files: string[]) => boolean }> = [
  // ─── CMS apps (file markers + composer fallback) ────────────────────────
  // WordPress: vanilla install has wp-config.php at root. Composer installs
  // (johnpbloch/wordpress, roots/wordpress) bundle the same files; the
  // file marker catches both.
  {
    framework: 'wordpress',
    match: (c, files) =>
      hasComposerRequire(c, 'johnpbloch/wordpress') ||
      hasComposerRequire(c, 'roots/wordpress') ||
      files.includes('wp-config.php') ||
      files.includes('wp-load.php') ||
      files.includes('wp-includes/version.php'),
  },
  // Drupal: D8+ ships core/lib/Drupal.php; D7 (legacy) has
  // includes/bootstrap.inc. Modern Drupal is composer-managed via
  // drupal/core or drupal/core-recommended.
  {
    framework: 'drupal',
    match: (c, files) =>
      hasComposerRequire(c, 'drupal/core') ||
      hasComposerRequire(c, 'drupal/core-recommended') ||
      files.includes('core/lib/Drupal.php') ||
      files.includes('core/includes/bootstrap.inc') ||
      files.includes('includes/bootstrap.inc'),
  },
  // Joomla: configuration.php at root + libraries/cms.php (J3) or
  // libraries/src/Version.php (J4+). configuration.php alone is too generic
  // (many PHP apps ship a file by that name) so we AND with a libraries/
  // marker to avoid false positives.
  {
    framework: 'joomla',
    match: (c, files) =>
      hasComposerRequire(c, 'joomla/application') ||
      hasComposerRequire(c, 'joomla/cms') ||
      (files.includes('configuration.php') &&
        (files.includes('libraries/cms.php') ||
          files.includes('libraries/src/Version.php'))),
  },

  // ─── Full-stack frameworks (composer-driven) ────────────────────────────
  // Lumen before Laravel — same vendor. Lumen projects may pull in
  // illuminate/* for shared components, so checking Laravel first would
  // falsely detect Lumen apps as Laravel.
  { framework: 'lumen',     match: (c) => hasComposerRequire(c, 'laravel/lumen-framework') },
  { framework: 'laravel',   match: (c) => hasComposerRequire(c, 'laravel/framework') || hasComposerRequire(c, 'illuminate/support') },

  // Symfony: symfony/symfony is the legacy all-in-one; symfony/framework-bundle
  // is the modern minimal install. Both indicate a Symfony app.
  { framework: 'symfony',   match: (c) => hasComposerRequire(c, 'symfony/symfony') || hasComposerRequire(c, 'symfony/framework-bundle') },

  // CodeIgniter: v3 ships as codeigniter/framework; v4 as codeigniter4/framework.
  { framework: 'codeigniter', match: (c) => hasComposerRequire(c, 'codeigniter4/framework') || hasComposerRequire(c, 'codeigniter/framework') },

  { framework: 'cakephp',   match: (c) => hasComposerRequire(c, 'cakephp/cakephp') },
  { framework: 'yii',       match: (c) => hasComposerRequire(c, 'yiisoft/yii2') || hasComposerRequire(c, 'yiisoft/app') },
  { framework: 'laminas',   match: (c) => hasComposerRequire(c, 'laminas/laminas-mvc') },
  { framework: 'phalcon',   match: (c) => hasComposerRequire(c, 'phalcon/cphalcon') },
  { framework: 'fuelphp',   match: (c) => hasComposerRequire(c, 'fuel/core') },
  { framework: 'spiral',    match: (c) => hasComposerRequire(c, 'spiral/framework') },

  // Swoole: usually an extension (ext-swoole in require) rather than a
  // composer package. Hyperf (the main Swoole framework) ships its own
  // engine package — treat that as Swoole too since users picking Hyperf
  // are picking the Swoole runtime.
  { framework: 'swoole',    match: (c) => hasComposerRequire(c, 'ext-swoole') || hasComposerRequire(c, 'swoole/swoole') || hasComposerRequire(c, 'hyperf/engine') },

  // ─── Microframeworks (last — leaf routing libs) ────────────────────────
  { framework: 'mezzio',    match: (c) => hasComposerRequire(c, 'mezzio/mezzio') },
  { framework: 'slim',      match: (c) => hasComposerRequire(c, 'slim/slim') || hasComposerRequire(c, 'slim/slim-psr7') },
  { framework: 'flight',    match: (c) => hasComposerRequire(c, 'flightphp/core') || hasComposerRequire(c, 'flightphp/flight') },
  { framework: 'fatfree',   match: (c) => hasComposerRequire(c, 'bcosca/fatfree') },
  { framework: 'klein',     match: (c) => hasComposerRequire(c, 'klein/klein') },
];

/**
 * Python detection rules. Order = priority; first matching rule wins.
 *
 * FastAPI before Starlette — FastAPI depends on Starlette for routing, so
 * a FastAPI project's dep list always contains both names. Without this
 * ordering FastAPI projects would falsely detect as Starlette.
 *
 * Quart before Flask — Quart is async-Flask-compat; some Quart projects
 * also pin flask for sync fallbacks. Quart wins to surface the async runtime.
 *
 * Litestar (formerly Starlite) accepts both package names — older projects
 * still use `starlite` on PyPI. Either match wins.
 *
 * Django, Starlette (standalone), Sanic, Falcon, Pyramid, Bottle are all
 * standalone (no shared-vendor risk). Bottle and Flask tend to be used as
 * microframeworks; checked at their natural positions (Flask after Quart
 * for the reason above; Bottle last as the leaf-iest of the leafs).
 *
 * Match input is the parsed dep set from parsePythonDeps(). All names are
 * lowercased per PyPI convention; rule entries use the same case.
 */
const RULES_PYTHON: ReadonlyArray<{ framework: Framework; match: (deps: PythonDeps) => boolean }> = [
  // FastAPI depends on Starlette — must check first.
  { framework: 'fastapi',   match: (d) => hasPythonDep(d, 'fastapi') },
  // Litestar was renamed from Starlite — accept both package names.
  { framework: 'litestar',  match: (d) => hasPythonDep(d, 'litestar') || hasPythonDep(d, 'starlite') },
  // Quart before Flask (Quart is async-Flask-compat; some Quart projects
  // also pin flask).
  { framework: 'quart',     match: (d) => hasPythonDep(d, 'quart') },
  { framework: 'flask',     match: (d) => hasPythonDep(d, 'flask') },
  // Django is standalone.
  { framework: 'django',    match: (d) => hasPythonDep(d, 'django') },
  // Starlette checked after FastAPI so pure-Starlette projects (no fastapi
  // dep) still detect correctly.
  { framework: 'starlette', match: (d) => hasPythonDep(d, 'starlette') },
  { framework: 'sanic',     match: (d) => hasPythonDep(d, 'sanic') },
  { framework: 'falcon',    match: (d) => hasPythonDep(d, 'falcon') },
  { framework: 'pyramid',   match: (d) => hasPythonDep(d, 'pyramid') },
  { framework: 'bottle',    match: (d) => hasPythonDep(d, 'bottle') },
];

/**
 * Go detection rules. Order = priority; first matching rule wins.
 *
 * All rules match on module-path prefixes since Go deps are full URLs.
 * Order doesn't matter much for Go (no framework depends on another in this
 * list), but we keep stable ordering for determinism. Buffalo before Gorilla
 * is the one ordering concern — Buffalo uses gorilla/mux internally, so a
 * Buffalo project would falsely match Gorilla without this ordering.
 */
const RULES_GO: ReadonlyArray<{ framework: Framework; match: (deps: GoDeps) => boolean }> = [
  { framework: 'gin',     match: (d) => hasGoDepPrefix(d, 'github.com/gin-gonic/gin') },
  { framework: 'echo',    match: (d) => hasGoDepPrefix(d, 'github.com/labstack/echo') },
  { framework: 'fiber',   match: (d) => hasGoDepPrefix(d, 'github.com/gofiber/fiber') },
  { framework: 'chi',     match: (d) => hasGoDepPrefix(d, 'github.com/go-chi/chi') },
  // Buffalo before Gorilla — Buffalo uses gorilla/mux internally.
  { framework: 'buffalo', match: (d) => hasGoDepPrefix(d, 'github.com/gobuffalo/buffalo') || hasGoDepPrefix(d, 'github.com/gobuffalo/') },
  { framework: 'gorilla', match: (d) => hasGoDepPrefix(d, 'github.com/gorilla/') },
  { framework: 'beego',   match: (d) => hasGoDepPrefix(d, 'github.com/beego/beego') },
  { framework: 'revel',   match: (d) => hasGoDepPrefix(d, 'github.com/revel/revel') },
  { framework: 'goa',     match: (d) => hasGoDepPrefix(d, 'goa.design/goa') },
  { framework: 'huma',    match: (d) => hasGoDepPrefix(d, 'github.com/danielgtaylor/huma') },
  { framework: 'httprouter', match: (d) => hasGoDepPrefix(d, 'github.com/julienschmidt/httprouter') },
  { framework: 'encore',     match: (d) => hasGoDepPrefix(d, 'encore.dev') },
  { framework: 'atreugo',    match: (d) => hasGoDepPrefix(d, 'github.com/savsgio/atreugo') },
  { framework: 'gofr',       match: (d) => hasGoDepPrefix(d, 'gofr.dev') },
];

/**
 * Java detection rules. Order = priority; first matching rule wins.
 *
 * Spring is the dominant framework — checked first. Quarkus/Micronaut are
 * alternatives. Dropwizard/Vertx/Play/Javalin/Struts/Grails/Helidon follow.
 *
 * All rules match on groupId prefixes (e.g. org.springframework catches all
 * Spring Boot sub-modules). Struts' legacy groupId is org.apache.struts —
 * that's the only standalone (no shared-vendor risk) entry.
 */
const RULES_JAVA: ReadonlyArray<{ framework: Framework; match: (deps: JavaDeps) => boolean }> = [
  { framework: 'spring',     match: (d) => hasJavaDepPrefix(d, 'org.springframework') },
  { framework: 'quarkus',    match: (d) => hasJavaDepPrefix(d, 'io.quarkus') },
  { framework: 'micronaut',  match: (d) => hasJavaDepPrefix(d, 'io.micronaut') },
  { framework: 'dropwizard', match: (d) => hasJavaDepPrefix(d, 'io.dropwizard') },
  { framework: 'vertx',      match: (d) => hasJavaDepPrefix(d, 'io.vertx') },
  { framework: 'play',       match: (d) => hasJavaDepPrefix(d, 'com.typesafe.play') || hasJavaDepPrefix(d, 'org.playframework') },
  { framework: 'javalin',    match: (d) => hasJavaDepPrefix(d, 'io.javalin') },
  { framework: 'struts',     match: (d) => hasJavaDepPrefix(d, 'org.apache.struts') },
  { framework: 'grails',     match: (d) => hasJavaDepPrefix(d, 'org.grails') },
  { framework: 'helidon',    match: (d) => hasJavaDepPrefix(d, 'io.helidon') },
  // Spark (SparkJava) — microframework. groupId is com.sparkjava.
  { framework: 'spark',      match: (d) => hasJavaDepPrefix(d, 'com.sparkjava') },
  // Ratpack — small-app framework. groupId io.ratpack.
  { framework: 'ratpack',    match: (d) => hasJavaDepPrefix(d, 'io.ratpack') },
  // Jersey — JAX-RS reference impl. v1 used com.sun.jersey, v2+ uses
  // org.glassfish.jersey. Both prefixes accepted.
  { framework: 'jersey',     match: (d) => hasJavaDepPrefix(d, 'org.glassfish.jersey') || hasJavaDepPrefix(d, 'com.sun.jersey') },
  // Apache Wicket — component-based web framework.
  { framework: 'wicket',     match: (d) => hasJavaDepPrefix(d, 'org.apache.wicket') },
];

/**
 * Ruby detection rules. Rails dominates the ecosystem; the others are
 * listed in rough usage order. No framework depends on another in this list
 * (Sinatra is used standalone OR inside Padrino, but Padrino is checked
 * first so it wins when both are present).
 */
const RULES_RUBY: ReadonlyArray<{ framework: Framework; match: (deps: RubyDeps) => boolean }> = [
  // Padrino before Sinatra — Padrino is built on Sinatra.
  { framework: 'padrino', match: (d) => d.has('padrino') },
  { framework: 'rails',   match: (d) => d.has('rails') },
  { framework: 'sinatra', match: (d) => d.has('sinatra') },
  { framework: 'hanami',  match: (d) => d.has('hanami') },
  { framework: 'roda',    match: (d) => d.has('roda') },
  { framework: 'grape',   match: (d) => d.has('grape') },
  { framework: 'camping', match: (d) => d.has('camping') },
];

/**
 * Elixir detection rules. Phoenix dominates; Surface is a Phoenix UI lib
 * (checked after Phoenix so pure-Phoenix projects detect correctly); Ash
 * is a declarative framework; Plug is the underlying adapter spec (matches
 * any plug_* package).
 */
const RULES_ELIXIR: ReadonlyArray<{ framework: Framework; match: (deps: ElixirDeps) => boolean }> = [
  { framework: 'phoenix', match: (d) => d.has('phoenix') },
  { framework: 'surface', match: (d) => d.has('surface') },
  { framework: 'ash',     match: (d) => d.has('ash') },
  // LiveView standalone — only matches when phoenix_live_view is in deps
  // AND phoenix core is NOT (the common case where LiveView is used
  // separately from a full Phoenix app — rare but valid).
  { framework: 'liveview', match: (d) => d.has('phoenix_live_view') && !d.has('phoenix') },
  // Plug matches any atom starting with 'plug' (plug, plug_cowboy,
  // plug_caisson, etc.) — a Phoenix project also has plug_cowboy, which is
  // why this rule is last (Phoenix wins above).
  { framework: 'plug',    match: (d) => [...d].some((x) => x === 'plug' || x.startsWith('plug_')) },
];

/**
 * C# / .NET detection rules. Order matters: more specific packages (blazor,
 * signalr, orleans, etc.) before `aspnet` (the catch-all for any
 * Microsoft.AspNetCore.* reference).
 *
 *   • Blazor matches packages containing 'blazor' (Microsoft.AspNetCore.Blazor,
 *     Microsoft.AspNetCore.Components.WebAssembly, etc.).
 *   • SignalR matches packages containing 'signalr'.
 *   • Orleans matches packages containing 'orleans'.
 *   • Umbraco matches packages containing 'umbraco' (Umbraco.Cms.*).
 *   • MassTransit matches packages containing 'masstransit'.
 *   • Nancy matches packages containing 'nancy' (Nancy, Nancy.Hosting.Aspnet).
 *   • gRPC matches packages with the Grpc.* prefix (Grpc.AspNetCore,
 *     Grpc.Net.Client, etc.).
 *   • ASP.NET is the leaf rule — catches any Microsoft.AspNetCore.*
 *     reference. Checked last so a Blazor project doesn't falsely detect
 *     as plain ASP.NET.
 */
const RULES_CSHARP: ReadonlyArray<{ framework: Framework; match: (deps: CsharpDeps) => boolean }> = [
  { framework: 'blazor',      match: (d) => hasCsharpDepContaining(d, 'blazor') },
  { framework: 'signalr',     match: (d) => hasCsharpDepContaining(d, 'signalr') },
  { framework: 'orleans',     match: (d) => hasCsharpDepContaining(d, 'orleans') },
  { framework: 'umbraco',     match: (d) => hasCsharpDepContaining(d, 'umbraco') },
  { framework: 'orchard',     match: (d) => hasCsharpDepContaining(d, 'orchardcore') },
  { framework: 'masstransit', match: (d) => hasCsharpDepContaining(d, 'masstransit') },
  { framework: 'nancy',       match: (d) => hasCsharpDepContaining(d, 'nancy') },
  { framework: 'servicestack',match: (d) => hasCsharpDepPrefix(d, 'servicestack') },
  { framework: 'abp',         match: (d) => hasCsharpDepPrefix(d, 'volo.abp') || hasCsharpDepPrefix(d, 'abp') },
  { framework: 'wcf',         match: (d) => hasCsharpDepPrefix(d, 'system.servicemodel') },
  { framework: 'grpc',        match: (d) => hasCsharpDepPrefix(d, 'grpc') },
  // ASP.NET leaf rule — catches any Microsoft.AspNetCore.* reference.
  { framework: 'aspnet',      match: (d) => hasCsharpDepPrefix(d, 'microsoft.aspnetcore') },
];

/**
 * Per-language detection inputs. Each field is optional — caller passes
 * only the manifests that exist for the project. The detectFramework
 * function uses field presence to decide which language's rules to run.
 *
 *   composer — parsed composer.json (PHP). Pass null explicitly to mean
 *     "looked, no composer.json in this project" (file-marker rules for
 *     WordPress/Drupal/Joomla still fire). Leave undefined to mean "didn't
 *     look" (PHP rules skipped entirely — the safe default for non-PHP
 *     callers that don't want false positives from a stale empty set).
 *
 *   python — parsed dep-name set from requirements.txt + pyproject.toml.
 *     Falsy values (undefined, null, empty set) all skip Python rules.
 *     Callers should pass the result of parsePythonDeps() directly — it
 *     returns an empty set when neither file exists, which is correct
 *     "didn't find Python deps" behavior.
 *
 *   go — parsed dep set from go.mod. Same truthiness semantics as python.
 *
 *   java — parsed dep set from pom.xml + build.gradle. Same semantics.
 *
 *   ruby — parsed dep set from Gemfile. Same semantics.
 *
 *   elixir — parsed dep set from mix.exs. Same semantics.
 *
 *   csharp — parsed dep set from *.csproj. Same semantics.
 */
interface FrameworkDetectionInput {
  composer?: ComposerPkg;
  python?: PythonDeps | null;
  go?: GoDeps | null;
  java?: JavaDeps | null;
  ruby?: RubyDeps | null;
  elixir?: ElixirDeps | null;
  csharp?: CsharpDeps | null;
}

/**
 * Detect the most-likely framework from a parsed package.json + file list +
 * (optionally) per-language dep manifests. Returns null when no rule
 * matches (caller falls back to 'auto').
 *
 * Rule evaluation order: PHP → Python → Go → Java → Ruby → Elixir → C# → JS.
 *   • PHP first so a Laravel+Vue or Symfony+React project detects as the
 *     PHP framework, not the JS one.
 *   • Python second so a Django+React or Flask+Vue project detects as the
 *     Python framework.
 *   • Then Go/Java/Ruby/Elixir/C# — non-JS languages that don't share deps
 *     with each other or with JS. Order among them is arbitrary in practice
 *     (a project almost never has both go.mod AND Gemfile).
 *   • JS last as the "leaf" check.
 *
 * PHP rules fire only when `opts.composer !== undefined` (null = "looked,
 * not present"; undefined = "didn't look"). All other language rules fire
 * only when their dep set is truthy (an empty set is treated as "no deps
 * found in this language's manifests").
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
 *   detectFramework(null, ['wp-config.php'], { composer: { require: { 'johnpbloch/wordpress': '6.4' } } })
 *     → 'wordpress' (PHP rule wins on file marker + composer dep)
 *   detectFramework(null, [], { python: new Set(['django']) })
 *     → 'django'
 *   detectFramework(null, [], { python: new Set(['fastapi', 'starlette']) })
 *     → 'fastapi' (FastAPI rule wins over Starlette per ordering)
 *   detectFramework(null, [], { go: new Set(['github.com/gin-gonic/gin']) })
 *     → 'gin'
 *   detectFramework(null, [], { java: new Set(['org.springframework.boot']) })
 *     → 'spring'
 *   detectFramework(null, [], { ruby: new Set(['rails']) })
 *     → 'rails'
 *   detectFramework(null, [], { elixir: new Set(['phoenix']) })
 *     → 'phoenix'
 *   detectFramework(null, [], { csharp: new Set(['microsoft.aspnetcore.signalr']) })
 *     → 'signalr' (NOT 'aspnet' — signalr rule is checked first)
 */
export function detectFramework(
  pkg: Pkg,
  files: string[],
  opts?: FrameworkDetectionInput,
): Framework | null {
  // PHP rules first. hasComposerRequire tolerates null pkg by returning
  // false, so passing null through (file-marker-only path) is safe.
  if (opts?.composer !== undefined) {
    for (const rule of RULES_PHP) {
      if (rule.match(opts.composer, files)) return rule.framework;
    }
  }
  // Python rules next. An empty set is the natural "no Python files found"
  // result from parsePythonDeps — falsy check skips the loop trivially.
  if (opts?.python) {
    for (const rule of RULES_PYTHON) {
      if (rule.match(opts.python)) return rule.framework;
    }
  }
  if (opts?.go) {
    for (const rule of RULES_GO) {
      if (rule.match(opts.go)) return rule.framework;
    }
  }
  if (opts?.java) {
    for (const rule of RULES_JAVA) {
      if (rule.match(opts.java)) return rule.framework;
    }
  }
  if (opts?.ruby) {
    for (const rule of RULES_RUBY) {
      if (rule.match(opts.ruby)) return rule.framework;
    }
  }
  if (opts?.elixir) {
    for (const rule of RULES_ELIXIR) {
      if (rule.match(opts.elixir)) return rule.framework;
    }
  }
  if (opts?.csharp) {
    for (const rule of RULES_CSHARP) {
      if (rule.match(opts.csharp)) return rule.framework;
    }
  }
  // JS rules last as the leaf layer.
  for (const rule of RULES) {
    if (rule.match(pkg, files)) return rule.framework;
  }
  return null;
}

/**
 * Convenience: list of supported frameworks for the dashboard's framework
 * picker + for the public /api/config response (supportedFrameworks field).
 *
 * Order: 'auto' first, then SSR meta-frameworks, then backend, then PHP,
 * then Python, then Go, Java, Ruby, Elixir, C#, then SPA, then legacy.
 * Mirrors the user-facing grouping in the dashboard.
 */
export const SUPPORTED_FRAMEWORKS: readonly Framework[] = [
  'auto',
  // SSR meta-frameworks
  'next', 'nuxt', 'sveltekit', 'remix', 'astro',
  // Backend
  'nestjs', 'express', 'fastify', 'hono', 'adonis', 'elysia',
  // PHP
  'laravel', 'symfony', 'codeigniter', 'cakephp', 'yii',
  'laminas', 'phalcon', 'fuelphp', 'slim', 'lumen',
  'flight', 'fatfree', 'klein', 'mezzio', 'spiral',
  'swoole', 'wordpress', 'drupal', 'joomla',
  // Python
  'fastapi', 'django', 'flask', 'starlette', 'sanic',
  'falcon', 'litestar', 'quart', 'pyramid', 'bottle',
  // Go
  'gin', 'echo', 'fiber', 'chi', 'gorilla',
  'beego', 'buffalo', 'revel', 'goa', 'huma',
  'httprouter', 'encore', 'atreugo', 'gofr',
  // Java
  'spring', 'quarkus', 'micronaut', 'dropwizard', 'vertx',
  'play', 'javalin', 'struts', 'grails', 'helidon',
  'spark', 'ratpack', 'jersey', 'wicket',
  // Ruby
  'rails', 'sinatra', 'hanami', 'roda', 'padrino',
  'grape', 'camping',
  // Elixir
  'phoenix', 'plug', 'surface', 'ash', 'liveview',
  // C# / .NET
  'aspnet', 'blazor', 'signalr', 'orleans', 'nancy',
  'masstransit', 'umbraco', 'grpc', 'orchard',
  'servicestack', 'abp', 'wcf',
  // SPA
  'react', 'vue', 'angular', 'svelte', 'solid', 'preact', 'lit',
  // Legacy
  'elit', 'vite', 'static',
];
