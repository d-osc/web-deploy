#!/usr/bin/env node
/**
 * Auto-provision a GitHub push webhook for a project, using the GitHub OAuth
 * token stored on the user record (from the "Import from GitHub" flow).
 *
 * Calls GitHub's `POST /repos/{owner}/{repo}/hooks` API to create a webhook
 * pointing at our `/api/projects/:id/webhook` endpoint with the project's
 * stored secret. After running, push events on the configured branch will
 * trigger automatic redeployments — no manual per-push script invocation
 * needed.
 *
 * Usage:
 *   node scripts/setup-github-webhook.mjs <projectId> <publicUrl> [userId]
 *
 * `publicUrl` MUST be reachable from GitHub's webhook delivery service. In
 * local dev, that means a tunnel URL (cloudflared quick tunnel, ngrok, etc.)
 * — `localhost` will not work.
 *
 * `userId` is optional; defaults to the user that owns the project
 * (`project.ownerId`), or the first user with a stored GitHub token.
 *
 * Run from the project root.
 */
import { createDecipheriv, createHash } from 'node:crypto';
import fs from 'node:fs';

const PROJECT_ID = process.argv[2];
const PUBLIC_URL = process.argv[3];
const FORCED_USER_ID = process.argv[4];

if (!PROJECT_ID || !PUBLIC_URL) {
  console.error('Usage: node scripts/setup-github-webhook.mjs <projectId> <publicUrl> [userId]');
  console.error('  publicUrl must be reachable from GitHub (use cloudflared/ngrok URL, not localhost)');
  process.exit(1);
}

// ─── Load + decrypt the user's stored GitHub OAuth token ────────────────────
// Mirror of apps/control-plane/src/crypto/aes.ts — kept inline to avoid a TS
// import dependency. Uses the same AES-256-GCM scheme with the same
// WEB_DEPLOY_ENV_SECRET env var (or dev fallback).
function decrypt(blob) {
  const [ivB64, ctB64, tagB64] = blob.split(':');
  if (!ivB64 || !ctB64 || !tagB64) throw new Error('Malformed ciphertext blob');
  const key = createHash('sha256')
    .update(process.env.WEB_DEPLOY_ENV_SECRET ?? 'web-deploy-dev-env-secret', 'utf8')
    .digest();
  const iv = Buffer.from(ivB64, 'base64');
  const ct = Buffer.from(ctB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

// ─── Load project record ────────────────────────────────────────────────────
const projectsFile = fs.readFileSync('./data/projects/projects.ts', 'utf8');
const pStart = projectsFile.indexOf('[');
const pEnd = projectsFile.lastIndexOf(']');
const projects = JSON.parse(projectsFile.slice(pStart, pEnd + 1));
const project = projects.find((p) => p.id === PROJECT_ID);
if (!project) {
  console.error(`Project ${PROJECT_ID} not found`);
  process.exit(1);
}
if (!project.webhookSecret) {
  console.error(`Project ${project.name} has no webhookSecret — generate one first via the dashboard.`);
  process.exit(1);
}
const { provider, repo, branch } = project.gitSource;
if (provider !== 'github') {
  console.error(`This script only supports provider=github, but project uses ${provider}.`);
  process.exit(1);
}
if (!repo) {
  console.error(`Project ${project.name} has no repo configured.`);
  process.exit(1);
}

// ─── Load user with stored GitHub token ─────────────────────────────────────
const usersFile = fs.readFileSync('./data/users/users.ts', 'utf8');
const uStart = usersFile.indexOf('[');
const uEnd = usersFile.lastIndexOf(']');
const users = JSON.parse(usersFile.slice(uStart, uEnd + 1));
let user;
if (FORCED_USER_ID) {
  user = users.find((u) => u.id === FORCED_USER_ID);
  if (!user) {
    console.error(`User ${FORCED_USER_ID} not found`);
    process.exit(1);
  }
} else {
  // Prefer the project's owner; fall back to any user with a token.
  user = users.find((u) => u.id === project.ownerId && u.githubRepoAccessToken);
  if (!user) user = users.find((u) => u.githubRepoAccessToken);
}
if (!user || !user.githubRepoAccessToken) {
  console.error('No user with a stored GitHub token found.');
  console.error('Log in via the dashboard "Import from GitHub" flow first to grant repo scope.');
  process.exit(1);
}

let token;
try {
  token = decrypt(user.githubRepoAccessToken);
} catch (err) {
  console.error('Could not decrypt stored GitHub token:', err.message);
  console.error('Is WEB_DEPLOY_ENV_SECRET set to the same value the server is using?');
  process.exit(1);
}

console.log(`Project:   ${project.name} (${project.id})`);
console.log(`Repo:      github.com/${repo}`);
console.log(`Branch:    ${branch}`);
console.log(`User:      ${user.username} (${user.id})`);
console.log(`Public URL: ${PUBLIC_URL}`);

// ─── Build webhook URL + check for existing hooks ───────────────────────────
const webhookUrl = `${PUBLIC_URL.replace(/\/$/, '')}/api/projects/${project.id}/webhook`;
console.log(`Webhook URL: ${webhookUrl}`);

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'User-Agent': 'web-deploy-control-plane',
};

// List existing hooks to avoid duplicates. Treat 404/403 as "no access" —
// surface friendly error if the token doesn't have permission.
let existing = [];
try {
  const listRes = await fetch(`https://api.github.com/repos/${repo}/hooks?per_page=100`, { headers });
  if (listRes.status === 404 || listRes.status === 403) {
    const body = await listRes.json();
    throw new Error(`GitHub API returned ${listRes.status}: ${body?.message ?? 'no access'}`);
  }
  if (!listRes.ok) {
    throw new Error(`GitHub list hooks failed: HTTP ${listRes.status}`);
  }
  existing = await listRes.json();
} catch (err) {
  console.error(`\n✗ Could not list existing webhooks on ${repo}:`);
  console.error(`  ${err.message}`);
  console.error('  The stored token may be expired or revoked. Reconnect via the dashboard.');
  process.exit(1);
}

const dupe = existing.find((h) => h.config?.url === webhookUrl);
if (dupe) {
  console.log(`\n✓ Webhook already exists (id=${dupe.id}) — no action needed.`);
  console.log(`  Active: ${dupe.active}, Events: ${dupe.events?.join(', ')}`);
  process.exit(0);
}

// ─── Create the webhook ─────────────────────────────────────────────────────
const createRes = await fetch(`https://api.github.com/repos/${repo}/hooks`, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    config: {
      url: webhookUrl,
      content_type: 'json',
      secret: project.webhookSecret,
      insecure_ssl: '0',
    },
    events: ['push'],
    active: true,
  }),
});
const created = await createRes.json();
if (!createRes.ok) {
  console.error(`\n✗ GitHub refused to create webhook: HTTP ${createRes.status}`);
  console.error(`  ${created?.message ?? 'unknown error'}`);
  if (created?.errors) console.error('  Validation:', JSON.stringify(created.errors));
  process.exit(1);
}

console.log(`\n✓ Webhook created (id=${created.id})`);
console.log(`  Active: ${created.active}`);
console.log(`  Events: ${created.events?.join(', ')}`);
console.log(`  URL:    ${created.config?.url}`);
console.log(`\nNext: push a commit to ${branch} on GitHub — a new deployment should appear automatically.`);
