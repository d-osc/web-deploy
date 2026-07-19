import { ENGINE_VERSIONS, type Engine, type Framework } from '@web-deploy/shared-types';

/**
 * Minimal client-side zip inspector. Used by the Manual upload tab on the
 * New project page to pre-fill the project name + engine from package.json
 * BEFORE the user submits — saves a round-trip and gives instant feedback.
 *
 * Implementation: reads the zip central directory (no full extraction),
 * finds the root-most package.json, decompresses it (DEFLATE via the
 * browser's native DecompressionStream, or stored verbatim), parses the
 * JSON, and returns the file list for lockfile-based engine detection.
 *
 * No external deps. Modern browsers (Chrome 80+, Firefox 113+, Safari 16.4+)
 * all ship DecompressionStream — sufficient for our dashboard's target
 * audience (developers running a self-hosted PaaS).
 */

const EOCD_SIGNATURE = 0x06054b50; // PK\x05\x06
const CD_SIGNATURE = 0x02014b50; // PK\x01\x02
const LFH_SIGNATURE = 0x04034b50; // PK\x03\x04

const COMPRESSION_STORED = 0;
const COMPRESSION_DEFLATE = 8;

export interface ZipInspectionResult {
  /** Filenames of every entry in the zip's central directory. */
  files: string[];
  /** Parsed root package.json, or null if absent / unparseable. */
  packageJson: Record<string, unknown> | null;
  /** Path of the package.json we picked (root-most), or null if none. */
  packageJsonPath: string | null;
  /** Parsed root composer.json (PHP), or null if absent / unparseable. */
  composerJson: { require?: Record<string, unknown> } | null;
  /** Path of the composer.json we picked (root-most), or null if none. */
  composerJsonPath: string | null;
  /** Raw text of root requirements.txt (Python), or null if absent. */
  requirementsTxt: string | null;
  /** Path of the requirements.txt we picked (root-most), or null if none. */
  requirementsTxtPath: string | null;
  /** Raw text of root pyproject.toml (Python), or null if absent. */
  pyprojectToml: string | null;
  /** Path of the pyproject.toml we picked (root-most), or null if none. */
  pyprojectTomlPath: string | null;
  /** Raw text of root go.mod (Go), or null if absent. */
  goMod: string | null;
  /** Path of the go.mod we picked (root-most), or null if none. */
  goModPath: string | null;
  /** Raw text of root pom.xml (Java/Maven), or null if absent. */
  pomXml: string | null;
  /** Path of the pom.xml we picked (root-most), or null if none. */
  pomXmlPath: string | null;
  /** Raw text of root build.gradle or build.gradle.kts (Java/Gradle), or null. */
  buildGradle: string | null;
  /** Path of the build.gradle[.kts] we picked (root-most), or null if none. */
  buildGradlePath: string | null;
  /** Raw text of root Gemfile (Ruby), or null if absent. */
  gemfile: string | null;
  /** Path of the Gemfile we picked (root-most), or null if none. */
  gemfilePath: string | null;
  /** Raw text of root mix.exs (Elixir), or null if absent. */
  mixExs: string | null;
  /** Path of the mix.exs we picked (root-most), or null if none. */
  mixExsPath: string | null;
  /** Raw text of root *.csproj (C# / .NET), or null if absent. */
  csproj: string | null;
  /** Path of the *.csproj we picked (root-most), or null if none. */
  csprojPath: string | null;
}

interface CdEntry {
  filename: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

/**
 * Find the End of Central Directory record. Per the spec it lives at the
 * very end of the file (with an optional 22-byte min, plus room for a zip
 * comment up to 64 KiB). We scan backwards from the tail.
 */
function findEocdOffset(view: DataView): number {
  const minEocd = 22;
  const maxComment = 0xffff;
  const lowerBound = Math.max(0, view.byteLength - minEocd - maxComment);
  for (let i = view.byteLength - minEocd; i >= lowerBound; i--) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) return i;
  }
  return -1;
}

function readCentralDirectory(buffer: ArrayBuffer): CdEntry[] {
  const view = new DataView(buffer);
  const eocdOffset = findEocdOffset(view);
  if (eocdOffset === -1) {
    throw new Error('not a zip: end-of-central-directory record not found');
  }
  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  const entries: CdEntry[] = [];
  let offset = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    if (view.getUint32(offset, true) !== CD_SIGNATURE) break;
    const compressionMethod = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const filenameLength = view.getUint16(offset + 28, true);
    const extraFieldLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const filenameBytes = new Uint8Array(buffer, offset + 46, filenameLength);
    const filename = new TextDecoder().decode(filenameBytes);
    // Skip directories (filename ends with '/') — they have no data.
    if (!filename.endsWith('/')) {
      entries.push({
        filename,
        compressionMethod,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
      });
    }
    offset += 46 + filenameLength + extraFieldLength + commentLength;
  }
  return entries;
}

/**
 * Decompress (or copy) a single entry's payload. Returns the raw bytes.
 */
async function extractEntry(
  buffer: ArrayBuffer,
  entry: CdEntry
): Promise<Uint8Array> {
  const view = new DataView(buffer);
  const localOffset = entry.localHeaderOffset;
  if (view.getUint32(localOffset, true) !== LFH_SIGNATURE) {
    throw new Error(`invalid local file header for ${entry.filename}`);
  }
  const filenameLength = view.getUint16(localOffset + 26, true);
  const extraFieldLength = view.getUint16(localOffset + 28, true);
  const dataOffset = localOffset + 30 + filenameLength + extraFieldLength;
  const compressed = new Uint8Array(buffer, dataOffset, entry.compressedSize);

  if (entry.compressionMethod === COMPRESSION_STORED) {
    return compressed;
  }
  if (entry.compressionMethod === COMPRESSION_DEFLATE) {
    // DecompressionStream('deflate-raw') = raw DEFLATE (no zlib header),
    // which is what zip uses.
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([compressed]).stream().pipeThrough(ds);
    const out = await new Response(stream).arrayBuffer();
    return new Uint8Array(out);
  }
  throw new Error(
    `unsupported compression method ${entry.compressionMethod} for ${entry.filename}`
  );
}

/**
 * Pick the root-most file matching `name` from the central directory. Used
 * for both package.json and composer.json — both live at a project's root
 * and the "shallowest wins" rule is identical.
 *
 * Prefers a literal `<name>` at the root, falls back to the entry with the
 * shallowest nesting (fewest path separators). This handles both layouts:
 *   - zip with package.json at the root (most common)
 *   - zip wrapping a top-level dir like `myproject-1.0/package.json`
 *
 * Returns the entry + parsed path, or null if no match is present.
 */
function pickRootFile(entries: CdEntry[], name: string): CdEntry | null {
  const candidates = entries.filter((e) => {
    const base = e.filename.split('/').pop() ?? e.filename;
    return base === name;
  });
  if (candidates.length === 0) return null;
  // Sort by path depth (fewest slashes) — shallowest first. Ties broken
  // alphabetically for determinism.
  candidates.sort((a, b) => {
    const slashesA = (a.filename.match(/\//g) ?? []).length;
    const slashesB = (b.filename.match(/\//g) ?? []).length;
    if (slashesA !== slashesB) return slashesA - slashesB;
    return a.filename.localeCompare(b.filename);
  });
  return candidates[0] ?? null;
}

/**
 * Pick the root-most file whose basename matches `predicate`. Used for
 * extension-based lookups (e.g. `*.csproj`) where the name varies per
 * project (MyApp.csproj, Company.Product.csproj, …). Same depth-first
 * ordering as pickRootFile.
 */
function pickRootFileMatching(
  entries: CdEntry[],
  predicate: (basename: string) => boolean
): CdEntry | null {
  const candidates = entries.filter((e) => {
    const base = e.filename.split('/').pop() ?? e.filename;
    return predicate(base);
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const slashesA = (a.filename.match(/\//g) ?? []).length;
    const slashesB = (b.filename.match(/\//g) ?? []).length;
    if (slashesA !== slashesB) return slashesA - slashesB;
    return a.filename.localeCompare(b.filename);
  });
  return candidates[0] ?? null;
}

/**
 * Inspect a zip ArrayBuffer. Returns the file list + parsed root package.json
 * (if present) + parsed root composer.json (if present). Throws if the buffer
 * isn't a valid zip or if decompression fails — callers should catch and fall
 * back to manual entry / server validation.
 *
 * Composer.json is read for PHP framework detection (Laravel/Symfony/etc.).
 * Pure JS projects won't have one — composerJson comes back null in that case.
 * Pure PHP projects won't have a package.json — packageJson comes back null
 * in that case. Detection rules tolerate both.
 */
export async function inspectZip(
  buffer: ArrayBuffer
): Promise<ZipInspectionResult> {
  const entries = readCentralDirectory(buffer);
  const files = entries.map((e) => e.filename);

  // package.json (JS runtimes)
  let packageJson: Record<string, unknown> | null = null;
  let packageJsonPath: string | null = null;
  const pkgEntry = pickRootFile(entries, 'package.json');
  if (pkgEntry) {
    try {
      const bytes = await extractEntry(buffer, pkgEntry);
      const text = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        packageJson = parsed as Record<string, unknown>;
        packageJsonPath = pkgEntry.filename;
      }
    } catch {
      // Malformed JSON — leave null; the server will surface a build-time
      // error later if the file is actually broken.
    }
  }

  // composer.json (PHP)
  let composerJson: { require?: Record<string, unknown> } | null = null;
  let composerJsonPath: string | null = null;
  const composerEntry = pickRootFile(entries, 'composer.json');
  if (composerEntry) {
    try {
      const bytes = await extractEntry(buffer, composerEntry);
      const text = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        composerJson = parsed as { require?: Record<string, unknown> };
        composerJsonPath = composerEntry.filename;
      }
    } catch {
      // Malformed JSON — leave null.
    }
  }

  // requirements.txt + pyproject.toml (Python) — text format, no JSON.parse.
  // Either may be absent (non-Python projects); parsePythonDeps tolerates
  // null inputs and returns an empty set in that case.
  let requirementsTxt: string | null = null;
  let requirementsTxtPath: string | null = null;
  const reqEntry = pickRootFile(entries, 'requirements.txt');
  if (reqEntry) {
    try {
      const bytes = await extractEntry(buffer, reqEntry);
      requirementsTxt = new TextDecoder().decode(bytes);
      requirementsTxtPath = reqEntry.filename;
    } catch {
      // Decompression error — leave null.
    }
  }
  let pyprojectToml: string | null = null;
  let pyprojectTomlPath: string | null = null;
  const pyEntry = pickRootFile(entries, 'pyproject.toml');
  if (pyEntry) {
    try {
      const bytes = await extractEntry(buffer, pyEntry);
      pyprojectToml = new TextDecoder().decode(bytes);
      pyprojectTomlPath = pyEntry.filename;
    } catch {
      // Decompression error — leave null.
    }
  }

  // ─── Go / Java / Ruby / Elixir / C# manifests ────────────────────────────
  // All text format — same decompress + decode pattern as Python files.
  // Each parser tolerates null input (returns empty set).

  // go.mod (Go)
  let goMod: string | null = null;
  let goModPath: string | null = null;
  const goEntry = pickRootFile(entries, 'go.mod');
  if (goEntry) {
    try {
      const bytes = await extractEntry(buffer, goEntry);
      goMod = new TextDecoder().decode(bytes);
      goModPath = goEntry.filename;
    } catch {
      // Decompression error — leave null.
    }
  }

  // pom.xml (Java/Maven)
  let pomXml: string | null = null;
  let pomXmlPath: string | null = null;
  const pomEntry = pickRootFile(entries, 'pom.xml');
  if (pomEntry) {
    try {
      const bytes = await extractEntry(buffer, pomEntry);
      pomXml = new TextDecoder().decode(bytes);
      pomXmlPath = pomEntry.filename;
    } catch {
      // Decompression error — leave null.
    }
  }

  // build.gradle or build.gradle.kts (Java/Gradle) — Groovy variant preferred
  // when both exist (unusual in practice).
  let buildGradle: string | null = null;
  let buildGradlePath: string | null = null;
  const gradleEntry = pickRootFile(entries, 'build.gradle');
  const gradleKtsEntry = pickRootFile(entries, 'build.gradle.kts');
  const gradlePick = gradleEntry ?? gradleKtsEntry;
  if (gradlePick) {
    try {
      const bytes = await extractEntry(buffer, gradlePick);
      buildGradle = new TextDecoder().decode(bytes);
      buildGradlePath = gradlePick.filename;
    } catch {
      // Decompression error — leave null.
    }
  }

  // Gemfile (Ruby)
  let gemfile: string | null = null;
  let gemfilePath: string | null = null;
  const gemEntry = pickRootFile(entries, 'Gemfile');
  if (gemEntry) {
    try {
      const bytes = await extractEntry(buffer, gemEntry);
      gemfile = new TextDecoder().decode(bytes);
      gemfilePath = gemEntry.filename;
    } catch {
      // Decompression error — leave null.
    }
  }

  // mix.exs (Elixir)
  let mixExs: string | null = null;
  let mixExsPath: string | null = null;
  const mixEntry = pickRootFile(entries, 'mix.exs');
  if (mixEntry) {
    try {
      const bytes = await extractEntry(buffer, mixEntry);
      mixExs = new TextDecoder().decode(bytes);
      mixExsPath = mixEntry.filename;
    } catch {
      // Decompression error — leave null.
    }
  }

  // *.csproj (C# / .NET) — name varies per project (MyApp.csproj,
  // Company.Product.csproj, …). Use pickRootFileMatching for the glob.
  let csproj: string | null = null;
  let csprojPath: string | null = null;
  const csprojEntry = pickRootFileMatching(
    entries,
    (base) => base.endsWith('.csproj')
  );
  if (csprojEntry) {
    try {
      const bytes = await extractEntry(buffer, csprojEntry);
      csproj = new TextDecoder().decode(bytes);
      csprojPath = csprojEntry.filename;
    } catch {
      // Decompression error — leave null.
    }
  }

  return {
    files,
    packageJson,
    packageJsonPath,
    composerJson,
    composerJsonPath,
    requirementsTxt,
    requirementsTxtPath,
    pyprojectToml,
    pyprojectTomlPath,
    goMod,
    goModPath,
    pomXml,
    pomXmlPath,
    buildGradle,
    buildGradlePath,
    gemfile,
    gemfilePath,
    mixExs,
    mixExsPath,
    csproj,
    csprojPath,
  };
}

/**
 * Detect the engine from signals in the zip. Resolution order:
 *
 * JS runtimes (highest priority — package.json beats composer.json when a
 * PHP project vendors JS assets, etc.):
 *   1. `packageJson.packageManager` (npm/yarn/pnpm → node, bun → bun, deno → deno)
 *   2. `packageJson.engines.deno` presence → deno
 *   3. `bun.lockb` or `bun.lock` anywhere → bun
 *   4. `deno.json` or `deno.jsonc` anywhere → deno
 *   5. package.json present → node
 *
 * Non-JS languages (checked only when no JS marker matched):
 *   6. requirements.txt / pyproject.toml / Pipfile → python
 *   7. Gemfile → ruby
 *   8. composer.json → php
 *   9. mix.exs → elixir
 *  10. go.mod → go
 *  11. pom.xml / build.gradle[.kts] → java
 *  12. *.csproj / *.sln / *.fsproj → csharp
 *
 *  13. fallback → 'node'
 *
 * Marker priority mirrors detect-engine.ts on the server so both paths
 * agree on which engine is selected when several markers are present.
 */
export function detectEngine(
  packageJson: Record<string, unknown> | null,
  files: string[]
): Engine {
  // (1) packageManager field — explicit, corepack-style declaration.
  if (packageJson) {
    const pm = packageJson['packageManager'];
    if (typeof pm === 'string') {
      const lower = pm.toLowerCase();
      if (lower.startsWith('bun@') || lower.startsWith('bun/')) return 'bun';
      if (lower.startsWith('deno@') || lower.startsWith('deno/')) return 'deno';
      // npm@, yarn@, pnpm@, etc. all run on node
      return 'node';
    }
  }

  // (2) engines.deno presence — deno-native project.
  if (packageJson) {
    const engines = packageJson['engines'];
    if (engines && typeof engines === 'object' && 'deno' in engines) {
      return 'deno';
    }
  }

  // Helper: does any path's basename equal `name`? Root-level OR any depth
  // — matches the server-side detect-engine.ts behavior.
  const hasFile = (name: string): boolean =>
    files.some((f) => f === name || f.endsWith('/' + name));

  // (3) bun lockfile presence.
  if (hasFile('bun.lockb') || hasFile('bun.lock')) return 'bun';

  // (4) deno config presence.
  if (hasFile('deno.json') || hasFile('deno.jsonc')) return 'deno';

  // (5) package.json present (but no specific JS-runtime signal) → node.
  if (packageJson !== null) return 'node';

  // (6)-(11) Non-JS languages. Order mirrors server-side detect-engine.ts.
  if (hasFile('requirements.txt') || hasFile('pyproject.toml') || hasFile('Pipfile')) {
    return 'python';
  }
  if (hasFile('Gemfile') || hasFile('Gemfile.lock')) return 'ruby';
  if (hasFile('composer.json')) return 'php';
  if (hasFile('mix.exs')) return 'elixir';
  if (hasFile('go.mod')) return 'go';
  if (hasFile('Cargo.toml')) return 'rust';
  if (hasFile('build.zig')) return 'zig';
  if (hasFile('pom.xml') || hasFile('build.gradle') || hasFile('build.gradle.kts')) {
    return 'java';
  }

  // (12) .NET — match by extension (any *.csproj/*.sln/*.fsproj name).
  const hasDotnet = files.some((f) => {
    const base = f.split('/').pop() ?? f;
    return base.endsWith('.csproj') || base.endsWith('.sln') || base.endsWith('.fsproj');
  });
  if (hasDotnet) return 'csharp';

  // (13) Default — node is the safest bet because every JS runtime can run
  // an npm-style project, and our universal Dockerfile assumes node semantics.
  return 'node';
}

/**
 * Detect the most-likely framework from a parsed package.json + file list +
 * (optionally) composer.json. Mirrors server-side detect-framework.ts so the
 * dashboard's pre-fill agrees with what the server will compute on submit.
 * Returns null when no rule matches (caller falls back to 'auto' for the
 * framework picker).
 *
 * Priority: PHP rules first (when composerPkg is provided) so a Laravel+Vue
 * project detects as 'laravel' rather than 'vue'. Then SSR meta-frameworks
 * (next/nuxt/sveltekit/remix) BEFORE their underlying view libraries (Next
 * deps include react, but should detect as 'next' not 'react'). Then backend
 * frameworks (informational; route to auto.ts but show the name). Then Elit
 * (dep OR elit.config.ts file). Then SPA leaf view libraries.
 *
 * Framework concept applies to both JS (node/bun/deno) and PHP engines; for
 * other non-JS engines (python/go/etc.) the framework value is informational
 * only — per-language Dockerfile factories don't read it.
 */
type FrameworkPkg = {
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
  peerDependencies?: Record<string, unknown>;
} | null;

function hasFrameworkDep(pkg: FrameworkPkg, name: string): boolean {
  if (!pkg) return false;
  return (
    (pkg.dependencies?.[name] !== undefined) ||
    (pkg.devDependencies?.[name] !== undefined) ||
    (pkg.peerDependencies?.[name] !== undefined)
  );
}

/**
 * Parsed composer.json shape for PHP detection. Only `require` matters —
 * frameworks always live in production deps (checking require-dev would
 * falsely match a project that only uses a framework for test fixtures).
 */
type ComposerPkg = {
  require?: Record<string, unknown>;
} | null;

function hasComposerRequire(pkg: ComposerPkg, name: string): boolean {
  return pkg?.require?.[name] !== undefined;
}

const FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (pkg: FrameworkPkg, files: string[]) => boolean;
}> = [
  // SSR meta-frameworks first (they all depend on a view lib that would
  // otherwise falsely match later rules).
  { framework: 'next',      match: (p) => hasFrameworkDep(p, 'next') },
  { framework: 'nuxt',      match: (p) => hasFrameworkDep(p, 'nuxt') },
  { framework: 'sveltekit', match: (p) => hasFrameworkDep(p, '@sveltejs/kit') },
  {
    framework: 'remix',
    match: (p) =>
      hasFrameworkDep(p, '@remix-run/dev') || hasFrameworkDep(p, '@remix-run/node'),
  },
  // Astro — meta-framework that bundles React/Vue/Svelte integrations;
  // check before SPA leaf libs so e.g. @astrojs/react projects detect as
  // 'astro', not 'react'.
  { framework: 'astro',     match: (p) => hasFrameworkDep(p, 'astro') },
  // Backend frameworks (informational — all route to auto.ts on the server).
  { framework: 'nestjs',  match: (p) => hasFrameworkDep(p, '@nestjs/core') },
  { framework: 'adonis',  match: (p) => hasFrameworkDep(p, '@adonisjs/core') },
  { framework: 'elysia',  match: (p) => hasFrameworkDep(p, 'elysia') },
  { framework: 'fastify', match: (p) => hasFrameworkDep(p, 'fastify') },
  { framework: 'hono',    match: (p) => hasFrameworkDep(p, 'hono') },
  { framework: 'express', match: (p) => hasFrameworkDep(p, 'express') },
  // Elit — dep OR elit.config.{ts,js} file presence.
  {
    framework: 'elit',
    match: (p, f) =>
      hasFrameworkDep(p, 'elit') ||
      f.some((x) => x === 'elit.config.ts' || x === 'elit.config.js'),
  },
  // SPA leaf view libraries — checked after SSR variants so e.g. a Next.js
  // project (depends on react) detects as 'next', not 'react'.
  { framework: 'solid',   match: (p) => hasFrameworkDep(p, 'solid-js') },
  { framework: 'angular', match: (p) => hasFrameworkDep(p, '@angular/core') },
  { framework: 'svelte',  match: (p) => hasFrameworkDep(p, 'svelte') },
  { framework: 'vue',     match: (p) => hasFrameworkDep(p, 'vue') },
  {
    framework: 'react',
    match: (p) => hasFrameworkDep(p, 'react') && hasFrameworkDep(p, 'react-dom'),
  },
  // Preact — after react so canonical react projects win on the react rule.
  // Pure preact (no react-dom) falls through to this rule.
  { framework: 'preact',  match: (p) => hasFrameworkDep(p, 'preact') },
  // Lit — web components library, standalone (no rule conflicts).
  { framework: 'lit',     match: (p) => hasFrameworkDep(p, 'lit') },
];

/**
 * PHP detection rules. Order mirrors server-side detect-framework.ts:
 * CMS apps first (file markers primary), then Lumen before Laravel (same
 * vendor), then full-stack frameworks, then async (Swoole), then
 * microframeworks last so they don't shadow larger frameworks.
 *
 * File markers use `files.includes(name)` for root-level files OR
 * `files.some(f => f.startsWith(prefix))` for nested markers (e.g.
 * `core/lib/Drupal.php` for Drupal 8+). Server-side uses the same shape.
 */
const PHP_FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (composerPkg: ComposerPkg, files: string[]) => boolean;
}> = [
  // WordPress — vanilla install has wp-config.php at root; composer installs
  // ship johnpbloch/wordpress or roots/wordpress.
  {
    framework: 'wordpress',
    match: (c, files) =>
      hasComposerRequire(c, 'johnpbloch/wordpress') ||
      hasComposerRequire(c, 'roots/wordpress') ||
      files.includes('wp-config.php') ||
      files.includes('wp-load.php') ||
      files.includes('wp-includes/version.php'),
  },
  // Drupal — D8+ has core/lib/Drupal.php; D7 has includes/bootstrap.inc.
  {
    framework: 'drupal',
    match: (c, files) =>
      hasComposerRequire(c, 'drupal/core') ||
      hasComposerRequire(c, 'drupal/core-recommended') ||
      files.includes('core/lib/Drupal.php') ||
      files.includes('core/includes/bootstrap.inc') ||
      files.includes('includes/bootstrap.inc'),
  },
  // Joomla — configuration.php + libraries/cms.php (J3) or
  // libraries/src/Version.php (J4+). AND avoids false positives on the
  // generic configuration.php filename.
  {
    framework: 'joomla',
    match: (c, files) =>
      hasComposerRequire(c, 'joomla/application') ||
      hasComposerRequire(c, 'joomla/cms') ||
      (files.includes('configuration.php') &&
        (files.includes('libraries/cms.php') ||
          files.includes('libraries/src/Version.php'))),
  },
  // Lumen before Laravel — both ship illuminate/* components.
  { framework: 'lumen',     match: (c) => hasComposerRequire(c, 'laravel/lumen-framework') },
  { framework: 'laravel',   match: (c) => hasComposerRequire(c, 'laravel/framework') || hasComposerRequire(c, 'illuminate/support') },
  { framework: 'symfony',   match: (c) => hasComposerRequire(c, 'symfony/symfony') || hasComposerRequire(c, 'symfony/framework-bundle') },
  { framework: 'codeigniter', match: (c) => hasComposerRequire(c, 'codeigniter4/framework') || hasComposerRequire(c, 'codeigniter/framework') },
  { framework: 'cakephp',   match: (c) => hasComposerRequire(c, 'cakephp/cakephp') },
  { framework: 'yii',       match: (c) => hasComposerRequire(c, 'yiisoft/yii2') || hasComposerRequire(c, 'yiisoft/app') },
  { framework: 'laminas',   match: (c) => hasComposerRequire(c, 'laminas/laminas-mvc') },
  { framework: 'phalcon',   match: (c) => hasComposerRequire(c, 'phalcon/cphalcon') },
  { framework: 'fuelphp',   match: (c) => hasComposerRequire(c, 'fuel/core') },
  { framework: 'spiral',    match: (c) => hasComposerRequire(c, 'spiral/framework') },
  // Swoole — usually an ext- (PHP extension); Hyperf is the main Swoole
  // framework. Treat Hyperf deps as Swoole since they pick the Swoole runtime.
  { framework: 'swoole',    match: (c) => hasComposerRequire(c, 'ext-swoole') || hasComposerRequire(c, 'swoole/swoole') || hasComposerRequire(c, 'hyperf/engine') },
  // Microframeworks last.
  { framework: 'mezzio',    match: (c) => hasComposerRequire(c, 'mezzio/mezzio') },
  { framework: 'slim',      match: (c) => hasComposerRequire(c, 'slim/slim') || hasComposerRequire(c, 'slim/slim-psr7') },
  { framework: 'flight',    match: (c) => hasComposerRequire(c, 'flightphp/core') || hasComposerRequire(c, 'flightphp/flight') },
  { framework: 'fatfree',   match: (c) => hasComposerRequire(c, 'bcosca/fatfree') },
  { framework: 'klein',     match: (c) => hasComposerRequire(c, 'klein/klein') },
];

/**
 * Parsed Python dep names from requirements.txt + pyproject.toml. Same shape
 * as the server's PythonDeps type — Set<string> of lowercased names.
 */
type PythonDeps = ReadonlySet<string>;

/**
 * Parse Python dependency manifests. Client-side mirror of the server's
 * parsePythonDeps() in detect-framework.ts — same parsing rules, same
 * tolerance for missing/malformed input.
 *
 * Handles requirements.txt (one PEP 508 spec per line) and pyproject.toml
 * (`[project] dependencies` array + `[tool.poetry.dependencies]` table).
 * Either input may be null when the file is absent in the project.
 *
 * Pipfile is NOT parsed — same scope decision as the server (pipenv is
 * increasingly niche; requirements.txt + pyproject.toml cover the majority).
 */
export function parsePythonDeps(
  requirementsTxt: string | null,
  pyprojectToml: string | null
): PythonDeps {
  const deps = new Set<string>();

  if (requirementsTxt) {
    for (const rawLine of requirementsTxt.split(/\r?\n/)) {
      const line = rawLine.split('#')[0]!.trim();
      if (!line || line.startsWith('-')) continue;
      if (/^(https?:|git\+|file:|\.?\.?[\\/])/.test(line)) continue;
      const m = line.match(/^([a-zA-Z][a-zA-Z0-9_.-]*)/);
      if (m) deps.add(m[1]!.toLowerCase());
    }
  }

  if (pyprojectToml) {
    const projDepsMatch = pyprojectToml.match(/^\s*dependencies\s*=\s*\[([\s\S]*?)\]/m);
    if (projDepsMatch) {
      for (const sm of projDepsMatch[1]!.matchAll(/["']([^"']+)["']/g)) {
        const name = extractPythonPkgName(sm[1]!);
        if (name) deps.add(name);
      }
    }
    const poetryMatch = pyprojectToml.match(/\[tool\.poetry\.dependencies\]([\s\S]*?)(?=\n\[|$)/);
    if (poetryMatch) {
      for (const line of poetryMatch[1]!.split(/\r?\n/)) {
        const m = line.match(/^\s*([a-zA-Z][a-zA-Z0-9_.-]*)\s*=/);
        if (m && m[1]!.toLowerCase() !== 'python') {
          deps.add(m[1]!.toLowerCase());
        }
      }
    }
  }

  return deps;
}

function extractPythonPkgName(spec: string): string | null {
  const stripped = spec.split(';')[0]!.split('[')[0]!.trim();
  const m = stripped.match(/^([a-zA-Z][a-zA-Z0-9_.-]*)/);
  return m ? m[1]!.toLowerCase() : null;
}

function hasPythonDep(deps: PythonDeps, name: string): boolean {
  return deps.has(name);
}

// ─── Go deps (go.mod) — client mirror of server's parseGoDeps ──────────────

type GoDeps = ReadonlySet<string>;

export function parseGoDeps(goMod: string | null): GoDeps {
  const deps = new Set<string>();
  if (!goMod) return deps;
  const blockMatch = goMod.match(/require\s*\(([\s\S]*?)\)/);
  if (blockMatch) {
    for (const line of blockMatch[1]!.split(/\r?\n/)) {
      const m = line.match(/^\s*([^\s/][^\s]*)\s+v[\w.-]+/);
      if (m) deps.add(m[1]!.toLowerCase());
    }
  }
  for (const m of goMod.matchAll(/^\s*require\s+([^\s/][^\s]*)\s+v[\w.-]+/gm)) {
    deps.add(m[1]!.toLowerCase());
  }
  return deps;
}

function hasGoDepPrefix(deps: GoDeps, prefix: string): boolean {
  const p = prefix.toLowerCase().replace(/\/+$/, '');
  for (const d of deps) {
    if (d === p || d.startsWith(p + '/')) return true;
  }
  return false;
}

// ─── Java deps (pom.xml + build.gradle) ────────────────────────────────────

type JavaDeps = ReadonlySet<string>;

export function parseJavaDeps(
  pomXml: string | null,
  buildGradle: string | null
): JavaDeps {
  const deps = new Set<string>();
  if (pomXml) {
    for (const m of pomXml.matchAll(/<groupId>\s*([^<\s]+)\s*<\/groupId>/g)) {
      deps.add(m[1]!.toLowerCase());
    }
  }
  if (buildGradle) {
    for (const m of buildGradle.matchAll(/["']([a-zA-Z][\w.-]*):[a-zA-Z][\w.-]*:[^"']+["']/g)) {
      deps.add(m[1]!.toLowerCase());
    }
    for (const m of buildGradle.matchAll(/group\s*=\s*["']([a-zA-Z][\w.-]*)["']/g)) {
      deps.add(m[1]!.toLowerCase());
    }
  }
  return deps;
}

function hasJavaDepPrefix(deps: JavaDeps, prefix: string): boolean {
  const p = prefix.toLowerCase();
  for (const d of deps) {
    if (d === p || d.startsWith(p + '.')) return true;
  }
  return false;
}

// ─── Ruby deps (Gemfile) ───────────────────────────────────────────────────

type RubyDeps = ReadonlySet<string>;

export function parseRubyDeps(gemfile: string | null): RubyDeps {
  const deps = new Set<string>();
  if (!gemfile) return deps;
  for (const m of gemfile.matchAll(/^\s*gem\s+['"]([^'"]+)['"]/gm)) {
    deps.add(m[1]!.toLowerCase());
  }
  return deps;
}

// ─── Elixir deps (mix.exs) ─────────────────────────────────────────────────

type ElixirDeps = ReadonlySet<string>;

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

type CsharpDeps = ReadonlySet<string>;

export function parseCsharpDeps(csproj: string | null): CsharpDeps {
  const deps = new Set<string>();
  if (!csproj) return deps;
  for (const m of csproj.matchAll(/<(?:PackageReference|FrameworkReference)\s+Include=["']([^"']+)["']/g)) {
    deps.add(m[1]!.toLowerCase());
  }
  // Project SDK attribute — captures the project's template identity.
  // Microsoft.NET.Sdk.BlazorWebAssembly is the canonical Blazor WASM signal
  // (the UI packages themselves often don't contain "blazor" in name).
  const sdkMatch = csproj.match(/<Project\b[^>]*\sSdk=["']([^"']+)["']/i);
  if (sdkMatch) deps.add(sdkMatch[1]!.toLowerCase());
  return deps;
}

function hasCsharpDepContaining(deps: CsharpDeps, needle: string): boolean {
  const n = needle.toLowerCase();
  for (const d of deps) {
    if (d.includes(n)) return true;
  }
  return false;
}

function hasCsharpDepPrefix(deps: CsharpDeps, prefix: string): boolean {
  const p = prefix.toLowerCase();
  for (const d of deps) {
    if (d === p || d.startsWith(p + '.')) return true;
  }
  return false;
}

/**
 * Python detection rules. Order mirrors server-side detect-framework.ts:
 * FastAPI before Starlette (FastAPI depends on Starlette), Quart before
 * Flask (Quart is async-Flask-compat), Litestar accepts both new and old
 * (starlite) names. Standalone frameworks in between.
 */
const PYTHON_FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (deps: PythonDeps) => boolean;
}> = [
  { framework: 'fastapi',   match: (d) => hasPythonDep(d, 'fastapi') },
  { framework: 'litestar',  match: (d) => hasPythonDep(d, 'litestar') || hasPythonDep(d, 'starlite') },
  { framework: 'quart',     match: (d) => hasPythonDep(d, 'quart') },
  { framework: 'flask',     match: (d) => hasPythonDep(d, 'flask') },
  { framework: 'django',    match: (d) => hasPythonDep(d, 'django') },
  { framework: 'starlette', match: (d) => hasPythonDep(d, 'starlette') },
  { framework: 'sanic',     match: (d) => hasPythonDep(d, 'sanic') },
  { framework: 'falcon',    match: (d) => hasPythonDep(d, 'falcon') },
  { framework: 'pyramid',   match: (d) => hasPythonDep(d, 'pyramid') },
  { framework: 'bottle',    match: (d) => hasPythonDep(d, 'bottle') },
];

/**
 * Go / Java / Ruby / Elixir / C# detection rules. Order mirrors server-side
 * detect-framework.ts (Buffalo before Gorilla for Go since Buffalo uses
 * gorilla/mux; Padrino before Sinatra for Ruby since Padrino is built on
 * Sinatra; specific C# packages before aspnet catch-all).
 */
const GO_FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (deps: GoDeps) => boolean;
}> = [
  { framework: 'gin',     match: (d) => hasGoDepPrefix(d, 'github.com/gin-gonic/gin') },
  { framework: 'echo',    match: (d) => hasGoDepPrefix(d, 'github.com/labstack/echo') },
  { framework: 'fiber',   match: (d) => hasGoDepPrefix(d, 'github.com/gofiber/fiber') },
  { framework: 'chi',     match: (d) => hasGoDepPrefix(d, 'github.com/go-chi/chi') },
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

const JAVA_FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (deps: JavaDeps) => boolean;
}> = [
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
  { framework: 'spark',      match: (d) => hasJavaDepPrefix(d, 'com.sparkjava') },
  { framework: 'ratpack',    match: (d) => hasJavaDepPrefix(d, 'io.ratpack') },
  { framework: 'jersey',     match: (d) => hasJavaDepPrefix(d, 'org.glassfish.jersey') || hasJavaDepPrefix(d, 'com.sun.jersey') },
  { framework: 'wicket',     match: (d) => hasJavaDepPrefix(d, 'org.apache.wicket') },
];

const RUBY_FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (deps: RubyDeps) => boolean;
}> = [
  { framework: 'padrino', match: (d) => d.has('padrino') },
  { framework: 'rails',   match: (d) => d.has('rails') },
  { framework: 'sinatra', match: (d) => d.has('sinatra') },
  { framework: 'hanami',  match: (d) => d.has('hanami') },
  { framework: 'roda',    match: (d) => d.has('roda') },
  { framework: 'grape',   match: (d) => d.has('grape') },
  { framework: 'camping', match: (d) => d.has('camping') },
];

const ELIXIR_FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (deps: ElixirDeps) => boolean;
}> = [
  { framework: 'phoenix', match: (d) => d.has('phoenix') },
  { framework: 'surface', match: (d) => d.has('surface') },
  { framework: 'ash',     match: (d) => d.has('ash') },
  { framework: 'liveview', match: (d) => d.has('phoenix_live_view') && !d.has('phoenix') },
  { framework: 'plug',    match: (d) => [...d].some((x) => x === 'plug' || x.startsWith('plug_')) },
];

const CSHARP_FRAMEWORK_RULES: ReadonlyArray<{
  framework: Framework;
  match: (deps: CsharpDeps) => boolean;
}> = [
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
  { framework: 'aspnet',      match: (d) => hasCsharpDepPrefix(d, 'microsoft.aspnetcore') },
];

/**
 * Per-language detection inputs — client-side mirror of the server's
 * FrameworkDetectionInput interface.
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

export function detectFramework(
  pkg: FrameworkPkg,
  files: string[],
  opts?: FrameworkDetectionInput,
): Framework | null {
  // PHP rules first — same precedence as the server.
  if (opts?.composer !== undefined) {
    for (const rule of PHP_FRAMEWORK_RULES) {
      if (rule.match(opts.composer, files)) return rule.framework;
    }
  }
  // Python rules next.
  if (opts?.python) {
    for (const rule of PYTHON_FRAMEWORK_RULES) {
      if (rule.match(opts.python)) return rule.framework;
    }
  }
  // Go
  if (opts?.go) {
    for (const rule of GO_FRAMEWORK_RULES) {
      if (rule.match(opts.go)) return rule.framework;
    }
  }
  // Java
  if (opts?.java) {
    for (const rule of JAVA_FRAMEWORK_RULES) {
      if (rule.match(opts.java)) return rule.framework;
    }
  }
  // Ruby
  if (opts?.ruby) {
    for (const rule of RUBY_FRAMEWORK_RULES) {
      if (rule.match(opts.ruby)) return rule.framework;
    }
  }
  // Elixir
  if (opts?.elixir) {
    for (const rule of ELIXIR_FRAMEWORK_RULES) {
      if (rule.match(opts.elixir)) return rule.framework;
    }
  }
  // C#
  if (opts?.csharp) {
    for (const rule of CSHARP_FRAMEWORK_RULES) {
      if (rule.match(opts.csharp)) return rule.framework;
    }
  }
  // JS rules last.
  for (const rule of FRAMEWORK_RULES) {
    if (rule.match(pkg, files)) return rule.framework;
  }
  return null;
}

/**
 * Detect the engine version (e.g. '22' for node) from a parsed package.json.
 * Client-side mirror of the server's detectEngineVersion() so the dashboard's
 * version-dropdown pre-fill agrees with what the server will compute on submit.
 *
 * v1: only handles engine === 'node'. Reads `engines.node` (a semver
 * constraint like ">=22.0.0", "^22", "22.x", ">=20 <24"), pulls the leading
 * digit run, and validates against ENGINE_VERSIONS.node. Returns null when
 * absent/unparseable/not in the curated list — caller falls back to
 * DEFAULT_ENGINE_VERSION[engine] in that case.
 *
 * Non-JS version detection (requires-python from pyproject.toml, etc.) is
 * out of scope for v1 — server falls back to the per-engine default.
 */
export function detectEngineVersion(
  engine: Engine,
  packageJson: Record<string, unknown> | null
): string | null {
  if (engine !== 'node' || !packageJson) return null;
  const engines = packageJson['engines'];
  if (!engines || typeof engines !== 'object') return null;
  const nodeConstraint = (engines as Record<string, unknown>)['node'];
  if (typeof nodeConstraint !== 'string') return null;
  // Pull leading digit run from constraints like ">=22.0.0", "^22", "22.x",
  // ">=20 <24". First integer match wins — same logic as the server.
  const match = nodeConstraint.match(/\d+/);
  if (!match) return null;
  const major = match[0];
  return ENGINE_VERSIONS.node.includes(major) ? major : null;
}
