import type { Engine, Framework } from '@web-deploy/shared-types';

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
 * Pick the root-most package.json from the central directory. Prefers a
 * literal 'package.json' at the root, falls back to the entry with the
 * shallowest nesting (fewest path separators). This handles both layouts:
 *   - zip with package.json at the root (most common)
 *   - zip wrapping a top-level dir like `myproject-1.0/package.json`
 *
 * Returns the entry + parsed path, or null if no package.json is present.
 */
function pickRootPackageJson(entries: CdEntry[]): CdEntry | null {
  const candidates = entries.filter((e) => {
    const base = e.filename.split('/').pop() ?? e.filename;
    return base === 'package.json';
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
 * Inspect a zip ArrayBuffer. Returns the file list + parsed root package.json
 * (if present). Throws if the buffer isn't a valid zip or if decompression
 * fails — callers should catch and fall back to manual entry / server validation.
 */
export async function inspectZip(
  buffer: ArrayBuffer
): Promise<ZipInspectionResult> {
  const entries = readCentralDirectory(buffer);
  const files = entries.map((e) => e.filename);

  const pkgEntry = pickRootPackageJson(entries);
  if (!pkgEntry) {
    return { files, packageJson: null, packageJsonPath: null };
  }
  const bytes = await extractEntry(buffer, pkgEntry);
  const text = new TextDecoder().decode(bytes);
  let packageJson: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      packageJson = parsed as Record<string, unknown>;
    }
  } catch {
    // Malformed JSON — leave packageJson null; the server will surface
    // a build-time error later if the file is actually broken.
  }
  return { files, packageJson, packageJsonPath: pkgEntry.filename };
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
 * Detect the most-likely framework from a parsed package.json + file list.
 * Mirrors server-side detect-framework.ts so the dashboard's pre-fill agrees
 * with what the server will compute on submit. Returns null when no rule
 * matches (caller falls back to 'auto' for the framework picker).
 *
 * Priority: SSR meta-frameworks (next/nuxt/sveltekit/remix) BEFORE their
 * underlying view libraries (Next deps include react, but should detect as
 * 'next' not 'react'). Then backend frameworks (informational; route to
 * auto.ts but show the name). Then Elit (dep OR elit.config.ts file). Then
 * SPA leaf view libraries.
 *
 * Only meaningful for JS engines (node/bun/deno). Non-JS engines ignore
 * framework entirely — per-language Dockerfile factories don't read it.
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

export function detectFramework(
  pkg: FrameworkPkg,
  files: string[]
): Framework | null {
  for (const rule of FRAMEWORK_RULES) {
    if (rule.match(pkg, files)) return rule.framework;
  }
  return null;
}
