#!/usr/bin/env node
/**
 * Re-upload a zip for an existing Manual-upload project, triggering a fresh
 * deployment. Equivalent to the dashboard's "Re-upload zip" button (when it
 * exists) — useful from the CLI, automation, or before the UI ships.
 *
 * Usage:
 *   node scripts/reupload-zip.mjs <projectId> <zipPath> [token]
 *
 * `token` may be:
 *   - passed as the 3rd arg,
 *   - read from the WD_TOKEN env var,
 *   - the most recent non-expired PAT in data/pats/pats.ts (lastIssuedAt wins),
 *   - the legacy admin claim token if WD_ADMIN_CLAIM_TOKEN is set.
 *
 * The script POSTs raw zip bytes to /api/projects/:id/reupload-zip with
 * Content-Type: application/zip, mirroring what the dashboard would send.
 * Server-side the upload triggers an immediate deployment — no further action
 * needed.
 *
 * Run from the project root. Server must be reachable at http://localhost:4000.
 */
import fs from 'node:fs';
import path from 'node:path';

const PROJECT_ID = process.argv[2];
const ZIP_PATH = process.argv[3];
const TOKEN_ARG = process.argv[4];

const HOST = process.env.WD_HOST ?? 'http://localhost:4000';

if (!PROJECT_ID || !ZIP_PATH) {
  console.error('Usage: node scripts/reupload-zip.mjs <projectId> <zipPath> [token]');
  console.error('  Set WD_TOKEN env var or pass token as 3rd arg to skip the PAT lookup.');
  process.exit(1);
}

if (!fs.existsSync(ZIP_PATH) || !fs.statSync(ZIP_PATH).isFile()) {
  console.error(`Zip file not found: ${ZIP_PATH}`);
  process.exit(1);
}

const bytes = fs.readFileSync(ZIP_PATH);
if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
  console.error(`Not a zip file (missing PK magic bytes): ${ZIP_PATH}`);
  process.exit(1);
}
console.log(`Zip:    ${ZIP_PATH} (${bytes.length.toLocaleString()} bytes)`);

// ─── Resolve auth token ─────────────────────────────────────────────────────
function resolveToken() {
  if (TOKEN_ARG) return TOKEN_ARG;
  if (process.env.WD_TOKEN) return process.env.WD_TOKEN;
  // Try the most recent non-expired PAT.
  try {
    const t = fs.readFileSync('./data/pats/pats.ts', 'utf8');
    const arr = JSON.parse(t.slice(t.indexOf('['), t.lastIndexOf(']') + 1));
    const now = Date.now();
    const valid = arr.filter((p) => !p.expiresAt || Date.parse(p.expiresAt) > now);
    valid.sort((a, b) => Date.parse(b.lastIssuedAt ?? b.createdAt) - Date.parse(a.lastIssuedAt ?? a.createdAt));
    if (valid[0]?.token) {
      console.log(`Using PAT '${valid[0].name}' (id=${valid[0].id}, issued ${valid[0].lastIssuedAt ?? valid[0].createdAt})`);
      return valid[0].token;
    }
  } catch {
    // pats.ts may not exist yet — fall through.
  }
  return null;
}

const token = resolveToken();
if (!token) {
  console.error('\nNo auth token found. Options:');
  console.error('  1. Pass as 3rd arg: node scripts/reupload-zip.mjs <id> <zip> <token>');
  console.error('  2. Set WD_TOKEN env var');
  console.error('  3. Create a PAT via the dashboard → Account → Tokens');
  process.exit(1);
}

// ─── Upload ─────────────────────────────────────────────────────────────────
const url = `${HOST.replace(/\/$/, '')}/api/projects/${PROJECT_ID}/reupload-zip`;
console.log(`POST    ${url}`);

const res = await fetch(url, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/zip',
  },
  body: bytes,
});

if (res.status === 401) {
  const text = await res.text();
  console.error(`\n401 Unauthorized: ${text || 'token rejected'}`);
  console.error('Create a fresh PAT in the dashboard or pass a valid token as 3rd arg.');
  process.exit(1);
}
if (res.status === 404) {
  console.error(`\n404 Not Found: project ${PROJECT_ID} doesn't exist.`);
  process.exit(1);
}
if (!res.ok) {
  const text = await res.text();
  console.error(`\nHTTP ${res.status}: ${text}`);
  process.exit(1);
}

const body = await res.json();
console.log(`\n✓ Uploaded successfully`);
console.log(`  Project:   ${body.project?.name ?? PROJECT_ID}`);
console.log(`  zipUploadedAt: ${body.project?.zipUploadedAt}`);
console.log(`  Deployment: ${body.deployment?.id} (status: ${body.deployment?.status})`);
console.log(`  Link:      ${HOST}/projects/${PROJECT_ID}/deployments/${body.deployment?.id}`);
