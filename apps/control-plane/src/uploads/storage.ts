import { mkdir, readFile, writeFile, unlink, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { config } from '../config.ts';

/**
 * Filesystem-backed storage for zip-uploaded project sources.
 *
 * One file per project: `<uploadsDir>/<projectId>.zip`. Files are
 * overwritten in place on re-upload so the kaniko init container's
 * download URL stays stable across redeploys.
 *
 * No subdirectories — projectIds are UUIDs, flat layout is fine up to
 * tens of thousands of projects. If this ever becomes a bottleneck,
 * sharding by the first 2 hex chars of the id is the standard fix.
 */

/**
 * Validate the projectId so a malicious path can't escape uploadsDir via
 * `../`. We only accept the same character set as crypto.randomUUID()
 * produces: hex + dashes. Anything else is rejected before it reaches the
 * filesystem.
 */
const PROJECT_ID_RE = /^[a-f0-9-]{1,64}$/i;

function assertValidProjectId(projectId: string): void {
  if (!PROJECT_ID_RE.test(projectId)) {
    throw new Error(`invalid projectId: ${projectId}`);
  }
}

export function zipPathFor(projectId: string): string {
  assertValidProjectId(projectId);
  // POSIX-style join for the path that goes into URLs; consumers that need
  // a real filesystem path should call zipFsPathFor.
  return `${projectId}.zip`;
}

export function zipFsPathFor(projectId: string): string {
  assertValidProjectId(projectId);
  return `${config.uploadsDir}/${projectId}.zip`;
}

/**
 * URL kaniko's init container uses to fetch the zip. Built from
 * config.internalUrl (cluster-internal base) + the stable per-project path.
 *
 * Returned URL has no auth — the projectId UUID is the secret. Anyone who
 * can reach the cluster-internal URL can fetch any project's zip, which is
 * acceptable for a single-tenant control plane. Tighten with a presigned
 * token if/when this becomes multi-tenant.
 */
export function zipUrlFor(projectId: string): string {
  const base = config.internalUrl.replace(/\/+$/, '');
  return `${base}/api/zip-uploads/${projectId}`;
}

/**
 * Persist a zip blob to disk. Idempotent — overwrites any existing file
 * for the same projectId. Ensures the uploads directory exists (mkdir
 * recursive) before writing.
 *
 * Caller is responsible for enforcing config.maxZipBytes; this function
 * trusts the input. We don't double-check size here because the request
 * handler already validates Content-Length before reading the body.
 */
export async function saveZip(projectId: string, bytes: Buffer): Promise<void> {
  const path = zipFsPathFor(projectId);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
}

/** Read a project's zip back as a Buffer. Throws if the file is missing. */
export async function readZip(projectId: string): Promise<Buffer> {
  return readFile(zipFsPathFor(projectId));
}

/**
 * Best-effort delete. Used when a project is deleted (cascade cleanup) or
 * when a user uploads a brand-new zip that replaces the old one (no-op for
 * the saveZip overwrite path). Errors are swallowed — missing files are
 * not a problem for the caller.
 */
export async function deleteZip(projectId: string): Promise<void> {
  try {
    await unlink(zipFsPathFor(projectId));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
}

/** True if a zip file exists for this project. */
export async function hasZip(projectId: string): Promise<boolean> {
  try {
    await stat(zipFsPathFor(projectId));
    return true;
  } catch {
    return false;
  }
}
