import type { Engine } from '@web-deploy/shared-types';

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
 *   1. `packageJson.packageManager` (npm/yarn/pnpm → node, bun → bun, deno → deno)
 *   2. `packageJson.engines.deno` presence → deno
 *   3. `bun.lockb` or `bun.lock` anywhere → bun
 *   4. `deno.json` or `deno.jsonc` anywhere → deno
 *   5. fallback → 'node'
 *
 * Lockfile presence wins over packageJson for bun/deno because users may
 * leave a stale `packageManager` field — but a fresh lockfile is a strong
 * current signal. We check packageManager first because it's the explicit
 * corepack-style declaration.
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

  // (3) bun lockfile presence.
  const hasBunLock = files.some(
    (f) => f === 'bun.lockb' || f === 'bun.lock' || f.endsWith('/bun.lockb') || f.endsWith('/bun.lock')
  );
  if (hasBunLock) return 'bun';

  // (4) deno config presence.
  const hasDenoConfig = files.some(
    (f) =>
      f === 'deno.json' ||
      f === 'deno.jsonc' ||
      f.endsWith('/deno.json') ||
      f.endsWith('/deno.jsonc')
  );
  if (hasDenoConfig) return 'deno';

  // (5) Default — node is the safest bet because every JS runtime can run
  // an npm-style project, and our universal Dockerfile assumes node semantics.
  return 'node';
}
