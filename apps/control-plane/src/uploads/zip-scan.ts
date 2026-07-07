/**
 * Server-side zip central-directory scanner. Computes the path prefix the
 * build job's init script must strip so the kaniko build context has
 * package.json (or deno.json / bun.lock) at its root.
 *
 * Why: most users zip a FOLDER ("Compress <folder>" in Finder, "Download ZIP"
 * from GitHub) rather than the folder's contents. The resulting zip wraps
 * everything in a single top-level directory. Kaniko's build context is
 * `/workspace`, so a Dockerfile that does `COPY package*.json ./` needs
 * package.json at `/workspace/package.json` — not at
 * `/workspace/<folder>/package.json`.
 *
 * Algorithm: parse the End-of-Central-Directory record, walk every central
 * directory entry, and find the root-most "project marker" file. Markers
 * cover all supported languages (see PROJECT_MARKERS + DOTNET_EXTENSIONS):
 *   • JS: package.json / deno.json[c] / bun.lock[b]
 *   • Python: requirements.txt / pyproject.toml / Pipfile
 *   • Ruby: Gemfile
 *   • PHP: composer.json
 *   • Elixir: mix.exs
 *   • Go: go.mod
 *   • Java: pom.xml / build.gradle[.kts]
 *   • .NET: *.csproj / *.sln / *.fsproj
 *
 * Once we know the marker's path, the strip prefix is everything before
 * the filename. For `package.json` at root, prefix is ''. For
 * `quotation-starter/package.json`, prefix is `quotation-starter/`.
 *
 * Only forward slashes appear in zip filenames (per the spec), even when
 * the zip was created on Windows. We don't need to normalize separators.
 *
 * Implementation has no external deps so it can run inside the control
 * plane's existing Node runtime without bumping deps. Buffer reading uses
 * DataView for explicit endianness — zip is little-endian everywhere.
 */

import { inflateRawSync } from 'node:zlib';
import type { Engine, Framework } from '@web-deploy/shared-types';
import {
  detectFramework,
  parsePythonDeps,
  parseGoDeps,
  parseJavaDeps,
  parseRubyDeps,
  parseElixirDeps,
  parseCsharpDeps,
} from './detect-framework.ts';
import { detectEngineVersion } from './detect-engine-version.ts';

const EOCD_SIGNATURE = 0x06054b50; // PK\x05\x06
const CD_SIGNATURE = 0x02014b50; // PK\x01\x02
const LOCAL_SIGNATURE = 0x04034b50; // PK\x03\x04

const PROJECT_MARKERS = [
  // JS runtimes — highest priority (package.json wins over composer.json
  // when a PHP project vendors JS assets, etc.).
  'package.json',
  'deno.json',
  'deno.jsonc',
  'bun.lockb',
  'bun.lock',
  // Non-JS interpreted languages.
  'requirements.txt',
  'pyproject.toml',
  'Pipfile',
  'Gemfile',
  'Gemfile.lock',
  'composer.json',
  'composer.lock',
  'mix.exs',
  // Compiled languages.
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
];

/**
 * .NET uses filename-by-extension markers (*.csproj, *.sln, *.fsproj) — any
 * name. ZIP's `indexOf` exact match doesn't cover this; check separately.
 */
const DOTNET_EXTENSIONS = ['.csproj', '.sln', '.fsproj'];

/**
 * Return marker priority for a basename. Lower = stronger preference.
 * -1 = not a marker.
 *
 * Order mirrors detect-engine.ts MARKERS so both detection paths agree on
 * which marker wins when several are present at the same depth.
 */
function markerPriorityFor(basename: string): number {
  const idx = PROJECT_MARKERS.indexOf(basename);
  if (idx !== -1) return idx;
  if (DOTNET_EXTENSIONS.some((ext) => basename.endsWith(ext))) {
    return PROJECT_MARKERS.length; // lowest priority among markers
  }
  return -1;
}

/**
 * Find the End-of-Central-Directory record. Per spec it lives at the very
 * end of the file with optional trailing comment up to 64 KiB.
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

interface CdEntry {
  filename: string;
  /** Compression method: 0 = stored, 8 = deflate. */
  compressionMethod: number;
  /** Payload size after compression (matches local header's value). */
  compressedSize: number;
  /** Byte offset of the local file header for this entry. */
  localHeaderOffset: number;
}

function readCentralDirectory(buffer: Buffer): CdEntry[] {
  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength
  );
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
    const filenameLength = view.getUint16(offset + 28, true);
    const extraFieldLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const filenameBytes = buffer.subarray(offset + 46, offset + 46 + filenameLength);
    const filename = filenameBytes.toString('utf8');
    // Skip directory entries (filename ends with '/') — they have no
    // payload and aren't useful as project markers.
    if (!filename.endsWith('/')) {
      entries.push({
        filename,
        compressionMethod,
        compressedSize,
        localHeaderOffset,
      });
    }
    offset += 46 + filenameLength + extraFieldLength + commentLength;
  }
  return entries;
}

/**
 * Read + decompress a single entry's payload. Walks the local file header
 * (which has its own filename + extra-length fields that can differ from
 * the CD's, so we can't reuse those), then inflates the payload slice.
 *
 * Supports the two compression methods that package.json files ever use in
 * practice: stored (method 0, raw bytes) and deflate (method 8, raw DEFLATE
 * without zlib header — that's why we use inflateRawSync, not inflateSync).
 */
function readEntryPayload(buffer: Buffer, entry: CdEntry): Buffer {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const localOffset = entry.localHeaderOffset;
  if (view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
    throw new Error(
      `corrupt zip: local header signature missing at offset ${localOffset} for ${entry.filename}`
    );
  }
  const localFilenameLength = view.getUint16(localOffset + 26, true);
  const localExtraLength = view.getUint16(localOffset + 28, true);
  const dataStart = localOffset + 30 + localFilenameLength + localExtraLength;
  const slice = buffer.subarray(dataStart, dataStart + entry.compressedSize);
  if (entry.compressionMethod === 0) return slice;
  if (entry.compressionMethod === 8) return inflateRawSync(slice);
  throw new Error(
    `unsupported compression method ${entry.compressionMethod} for ${entry.filename}`
  );
}

/**
 * Pick the root-most project marker file from the central directory and
 * return its parent directory as the strip prefix.
 *
 * "Root-most" = the entry with the fewest path separators. Ties broken
 * alphabetically for determinism. If multiple marker types are present
 * (e.g. package.json + deno.json), package.json wins per PROJECT_MARKERS
 * order — we sort candidates by marker priority first, then by depth.
 *
 * Returns:
 *   - '' (empty string) if a marker is at the zip root — no stripping
 *     needed, files are already at the right level
 *   - 'something/' if the marker is one directory deep
 *   - 'a/b/c/' if the marker is multi-level deep
 *
 * Empty string is the common case for "zipped the contents directly"
 * (e.g. `zip -r out.zip .` from inside the project dir).
 */
export function findStripPrefix(bytes: Buffer): string {
  let entries: CdEntry[];
  try {
    entries = readCentralDirectory(bytes);
  } catch {
    // Corrupt or non-zip file — let downstream (kaniko magic-byte check,
    // unzip command) produce a friendlier error. Treat as no prefix.
    return '';
  }

  // Build candidates: marker file → list of (entry, markerPriority).
  // Lower markerPriority = stronger preference.
  const candidates: Array<{ entry: CdEntry; markerPriority: number }> = [];
  for (const entry of entries) {
    const base = entry.filename.split('/').pop() ?? entry.filename;
    const markerIdx = markerPriorityFor(base);
    if (markerIdx !== -1) {
      candidates.push({ entry, markerPriority: markerIdx });
    }
  }

  if (candidates.length === 0) {
    // No recognized marker — assume files are at root. The user's
    // Dockerfile (if custom) or the universal engine Dockerfile will
    // surface a clear error if package.json turns out to be missing.
    return '';
  }

  // Sort: marker priority first (package.json beats deno.json beats bun),
  // then path depth (shallower wins), then alphabetical for determinism.
  candidates.sort((a, b) => {
    if (a.markerPriority !== b.markerPriority) {
      return a.markerPriority - b.markerPriority;
    }
    const slashesA = (a.entry.filename.match(/\//g) ?? []).length;
    const slashesB = (b.entry.filename.match(/\//g) ?? []).length;
    if (slashesA !== slashesB) return slashesA - slashesB;
    return a.entry.filename.localeCompare(b.entry.filename);
  });

  const winner = candidates[0]!.entry.filename;
  const lastSlash = winner.lastIndexOf('/');
  if (lastSlash === -1) {
    // Marker is at the zip root — no prefix to strip.
    return '';
  }
  return winner.slice(0, lastSlash + 1); // include trailing slash
}

/**
 * Read `scripts` from the package.json entry inside a zip. Returns null when
 * the project has no package.json at the strip-prefix root, or when the
 * package.json is unparseable (caller treats both as "no scripts detected").
 *
 * `stripPrefix` is the value computed by findStripPrefix() for the same zip
 * — we look up the entry at exactly `${stripPrefix}package.json` so we read
 * the SAME package.json that the build will see at /workspace/package.json
 * after the init container's lift commands run. This avoids confusion when
 * a zip happens to contain nested package.json files (e.g. examples/).
 *
 * Decompression reuses readEntryPayload() — supports stored + deflate, which
 * covers every package.json you'll find in the wild. Zip64 (>4 GiB entries)
 * would need extra work; we intentionally skip that case since zips that
 * large are vanishingly rare for source-code uploads and the max-zip-bytes
 * cap is far below 4 GiB.
 */
export function extractPackageJsonScripts(
  bytes: Buffer,
  stripPrefix: string
): Record<string, string> | null {
  let entries: CdEntry[];
  try {
    entries = readCentralDirectory(bytes);
  } catch {
    return null;
  }
  const target = `${stripPrefix}package.json`;
  const entry = entries.find((e) => e.filename === target);
  if (!entry) return null;
  let payload: Buffer;
  try {
    payload = readEntryPayload(bytes, entry);
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload.toString('utf8'));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const scripts = (parsed as { scripts?: unknown }).scripts;
  if (typeof scripts !== 'object' || scripts === null) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(scripts as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
  }
  return out;
}

/**
 * Detect the framework (next/nuxt/react/vue/.../auto, plus PHP/Python/Go/
 * Java/Ruby/Elixir/C# frameworks) from a zip by reading the root package.json
 * + composer.json + per-language manifests (requirements.txt, go.mod, pom.xml,
 * Gemfile, mix.exs, *.csproj, …) + scanning the file list. Mirrors
 * extractPackageJsonScripts in shape — same zip, same stripPrefix, same
 * entry lookup.
 *
 * Used by the upload-zip route to auto-stamp Project.framework when the
 * client doesn't pass an explicit ?framework= query param. Returns null
 * when none of the manifests yields a detection, OR when no detection rule
 * matches — caller falls back to 'auto' in either case.
 *
 * The file list (used for elit.config.ts + WordPress/Drupal/Joomla markers)
 * comes from the central directory's filenames — no decompression needed
 * for that part. We pass ALL files relative to the strip prefix (not just
 * root-level) because PHP markers can be nested (e.g. core/lib/Drupal.php
 * for Drupal 8+, includes/bootstrap.inc for Drupal 7). JS rules use exact
 * string match so passing nested paths doesn't change their behavior.
 */
export function detectFrameworkFromZip(
  bytes: Buffer,
  stripPrefix: string
): Framework | null {
  let entries: CdEntry[];
  try {
    entries = readCentralDirectory(bytes);
  } catch {
    return null;
  }
  // Build file list relative to the strip prefix. Unlike JS-only detection,
  // PHP file markers can be nested (wp-includes/version.php,
  // core/lib/Drupal.php) so we keep every file, not just root-level ones.
  // JS detection rules use exact-string match, so nested paths don't
  // falsely trigger them.
  const relFiles = entries
    .map((e) =>
      e.filename.startsWith(stripPrefix)
        ? e.filename.slice(stripPrefix.length)
        : e.filename
    )
    // Drop directory entries (trailing '/') — they aren't files and would
    // pollute the file list with non-existent paths in detection rules.
    .filter((rel) => !rel.endsWith('/'));

  /**
   * Helper: read a root-level text file from the zip, or null if missing.
   * Reused for every text-format manifest (composer.json's JSON.parse path
   * is handled separately since it's not text-but-parsed-by-regex).
   */
  function readRootText(relName: string): string | null {
    const target = `${stripPrefix}${relName}`;
    const entry = entries.find((e) => e.filename === target);
    if (!entry) return null;
    try {
      return readEntryPayload(bytes, entry).toString('utf8');
    } catch {
      return null;
    }
  }

  /**
   * Helper: find + read the FIRST root-level file whose name matches a
   * predicate. Used for *.csproj (name varies per project — MyApp.csproj,
   * Company.Product.csproj, etc.).
   */
  function readRootMatching(predicate: (relName: string) => boolean): string | null {
    for (const entry of entries) {
      if (!entry.filename.startsWith(stripPrefix)) continue;
      const rel = entry.filename.slice(stripPrefix.length);
      if (rel.endsWith('/') || rel.includes('/')) continue; // root level only
      if (predicate(rel)) {
        try {
          return readEntryPayload(bytes, entry).toString('utf8');
        } catch {
          // fall through to next match
        }
      }
    }
    return null;
  }

  // Read root package.json (may be absent for non-JS projects — that's fine,
  // detectFramework tolerates a null pkg arg).
  let pkg: Record<string, unknown> | null = null;
  const pkgTarget = `${stripPrefix}package.json`;
  const pkgEntry = entries.find((e) => e.filename === pkgTarget);
  if (pkgEntry) {
    try {
      const pkgPayload = readEntryPayload(bytes, pkgEntry);
      const parsed = JSON.parse(pkgPayload.toString('utf8'));
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        pkg = parsed as Record<string, unknown>;
      }
    } catch {
      // Unparseable package.json — fall through to null; detectFramework
      // handles a null pkg arg gracefully.
    }
  }

  // Read root composer.json (may be absent for non-PHP projects — also fine).
  // Explicit null-vs-undefined distinction matters to detectFramework:
  //   undefined = "caller didn't look, skip PHP rules"
  //   null      = "looked; no composer.json in this project"
  // We pass null so PHP file-marker rules (wp-config.php etc.) still fire
  // for projects that ship no composer.json.
  let composerPkg: { require?: Record<string, unknown> } | null = null;
  const composerTarget = `${stripPrefix}composer.json`;
  const composerEntry = entries.find((e) => e.filename === composerTarget);
  if (composerEntry) {
    try {
      const composerPayload = readEntryPayload(bytes, composerEntry);
      const parsed = JSON.parse(composerPayload.toString('utf8'));
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        composerPkg = parsed as { require?: Record<string, unknown> };
      }
    } catch {
      // Unparseable composer.json — fall through to null.
    }
  }

  // Read Python manifests (requirements.txt + pyproject.toml). Both text
  // format — no JSON.parse, just utf8 string. Either may be absent
  // (non-Python projects). parsePythonDeps tolerates null inputs.
  const requirementsTxt = readRootText('requirements.txt');
  const pyprojectToml = readRootText('pyproject.toml');
  const pythonDeps = parsePythonDeps(requirementsTxt, pyprojectToml);

  // Read Go manifest (go.mod). Single text file at root.
  const goDeps = parseGoDeps(readRootText('go.mod'));

  // Read Java manifests (pom.xml + build.gradle[.kts]). Both text format.
  // Either may be present (Maven projects have pom.xml, Gradle have
  // build.gradle). parseJavaDeps merges both into one set.
  const pomXml = readRootText('pom.xml');
  // build.gradle and build.gradle.kts — same parser handles both (the
  // groupId regex matches Groovy DSL strings; Kotlin DSL is captured by the
  // `group = "..."` regex). Pick whichever exists.
  const buildGradle = readRootText('build.gradle') ?? readRootText('build.gradle.kts');
  const javaDeps = parseJavaDeps(pomXml, buildGradle);

  // Read Ruby manifest (Gemfile). Single text file at root.
  const rubyDeps = parseRubyDeps(readRootText('Gemfile'));

  // Read Elixir manifest (mix.exs). Single text file at root.
  const elixirDeps = parseElixirDeps(readRootText('mix.exs'));

  // Read C# manifest (*.csproj). Name varies per project, so glob-find the
  // first root-level .csproj entry. Multiple .csproj files (rare for web
  // apps — usually one solution with one main project) — we read only the
  // first; detection looks at PackageReference across the whole file.
  const csproj = readRootMatching((rel) => rel.endsWith('.csproj'));
  const csharpDeps = parseCsharpDeps(csproj);

  // If we found nothing to detect from, bail early so we don't pass empty
  // inputs to detectFramework (which would iterate rules uselessly). The
  // .size === 0 checks cover the "no manifests for this language" cases.
  if (
    pkg === null &&
    composerPkg === null &&
    pythonDeps.size === 0 &&
    goDeps.size === 0 &&
    javaDeps.size === 0 &&
    rubyDeps.size === 0 &&
    elixirDeps.size === 0 &&
    csharpDeps.size === 0
  ) {
    return null;
  }

  return detectFramework(pkg, relFiles, {
    composer: composerPkg,
    python: pythonDeps,
    go: goDeps,
    java: javaDeps,
    ruby: rubyDeps,
    elixir: elixirDeps,
    csharp: csharpDeps,
  });
}

/**
 * Detect the engine version (e.g. '22' for node when package.json's
 * `engines.node` is `">=22"`) from a zip's root package.json. Same shape
 * as detectFrameworkFromZip — same zip, same stripPrefix, same entry
 * lookup, different result type.
 *
 * Used by the upload-zip route to auto-stamp Project.engineVersion when
 * the client doesn't pass an explicit ?engineVersion= query param. Returns
 * null when package.json is missing/unparseable, the engine isn't 'node'
 * (v1 only detects node versions), or the constraint doesn't resolve to
 * a curated major. Caller falls back to DEFAULT_ENGINE_VERSION[engine].
 */
export function detectEngineVersionFromZip(
  bytes: Buffer,
  stripPrefix: string,
  engine: Engine
): string | null {
  let entries: CdEntry[];
  try {
    entries = readCentralDirectory(bytes);
  } catch {
    return null;
  }
  const target = `${stripPrefix}package.json`;
  const entry = entries.find((e) => e.filename === target);
  if (!entry) return null;
  let payload: Buffer;
  try {
    payload = readEntryPayload(bytes, entry);
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload.toString('utf8'));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  return detectEngineVersion(engine, parsed as Record<string, unknown>);
}
