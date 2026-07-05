#!/usr/bin/env node
/**
 * Smoke-test the push-to-deploy webhook flow without setting up a tunnel.
 *
 * Builds a fake GitHub `push` webhook payload for a project, signs it with
 * the project's stored webhook secret, and posts it to the local webhook
 * endpoint. If the webhook handler is wired correctly, the server should
 * create a new deployment for the pushed sha.
 *
 * Usage:
 *   node scripts/test-push-webhook.mjs <projectId> [sha]
 *
 * If `sha` is omitted, we use the repo's current HEAD sha for the
 * configured branch (looked up via `git ls-remote`). That way the build
 * job actually has a real commit to clone.
 *
 * Run from the project root. Reads the project record from
 * `data/projects/projects.ts` to find the webhook secret + branch + repo.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const PROJECT_ID = process.argv[2];
const FORCED_SHA = process.argv[3];

if (!PROJECT_ID) {
  console.error('Usage: node scripts/test-push-webhook.mjs <projectId> [sha]');
  process.exit(1);
}

// ─── Load project record from the DB ────────────────────────────────────────
// The projects.ts file is a TS module but the export is plain JS-array-shaped;
// we eval just the array literal to skip a TS compiler dependency.
const fs = await import('node:fs');
const projectsFile = fs.readFileSync('./data/projects/projects.ts', 'utf8');
// Extract the array literal between the first `[` and the matching final `]`.
const start = projectsFile.indexOf('[');
const end = projectsFile.lastIndexOf(']');
const arr = JSON.parse(projectsFile.slice(start, end + 1));
const project = arr.find((p) => p.id === PROJECT_ID);
if (!project) {
  console.error(`Project ${PROJECT_ID} not found in data/projects/projects.ts`);
  console.error('Available projects:', arr.map((p) => `${p.id} (${p.name})`).join('\n  '));
  process.exit(1);
}
if (!project.webhookSecret) {
  console.error(`Project ${project.name} has no webhook secret — generate one first via the dashboard Webhook tab.`);
  process.exit(1);
}

const { branch, repo, provider } = project.gitSource;
if (provider !== 'github') {
  console.error(`This script only simulates GitHub push events, but project ${project.name} uses provider=${provider}.`);
  process.exit(1);
}

// ─── Resolve the sha to "push" ──────────────────────────────────────────────
let sha = FORCED_SHA;
if (!sha) {
  // Use the current tip of the project's configured branch so the build job
  // has something real to clone. Falls back to HEAD if the branch lookup
  // fails (deleted branch, network issue).
  const url = `https://github.com/${repo}.git`;
  try {
    const out = execFileSync(
      'git',
      ['ls-remote', url, `refs/heads/${branch}`],
      { timeout: 20_000, encoding: 'utf8' }
    ).trim();
    sha = out.split(/\s+/)[0];
    if (!sha) throw new Error(`empty ls-remote output:\n${out}`);
  } catch (err) {
    console.error(`Couldn't resolve sha for branch ${branch} on ${url}:`, err.message);
    process.exit(1);
  }
}
console.log(`Project:  ${project.name} (${project.id})`);
console.log(`Branch:   ${branch}`);
console.log(`SHA:      ${sha}`);
console.log(`Repo:     ${provider}/${repo}`);

// ─── Build the fake push payload ────────────────────────────────────────────
// Minimal shape that parsePushPayload + the route handler need. GitHub's real
// payloads have many more fields but we don't need them.
const beforeSha = '0'.repeat(40); // 40-char zero hash = "no previous commit" sentinel
const payload = {
  ref: `refs/heads/${branch}`,
  before: beforeSha,
  after: sha,
  repository: { full_name: repo },
  commits: [
    { id: sha, message: 'Test push from scripts/test-push-webhook.mjs' },
  ],
};
const body = Buffer.from(JSON.stringify(payload));

// ─── Compute HMAC-SHA256 signature ──────────────────────────────────────────
const signature =
  'sha256=' + createHmac('sha256', project.webhookSecret).update(body).digest('hex');

console.log('\nPosting to webhook endpoint:');
console.log(`  POST http://localhost:4000/api/projects/${project.id}/webhook`);
console.log(`  X-GitHub-Event: push`);
console.log(`  X-Hub-Signature-256: ${signature.slice(0, 24)}…`);

// ─── Send the webhook ───────────────────────────────────────────────────────
const res = await fetch(`http://localhost:4000/api/projects/${project.id}/webhook`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-GitHub-Event': 'push',
    'X-Hub-Signature-256': signature,
  },
  body,
});
const text = await res.text();
console.log(`\nResponse: HTTP ${res.status}`);
console.log(`  ${text}`);

// ─── Poll the deployments endpoint to confirm a new deployment was created ──
if (res.status === 200) {
  console.log('\nChecking deployments list for a fresh deployment…');
  // The webhook endpoint doesn't return the deployment ID (it returns a
  // generic OK to avoid leaking state). Poll the deployments endpoint with
  // an admin token to find one matching our sha. For local dev, we read the
  // deployments DB file directly to skip auth.
  try {
    const depFile = fs.readFileSync('./data/deployments/deployments.ts', 'utf8');
    const dStart = depFile.indexOf('[');
    const dEnd = depFile.lastIndexOf(']');
    const deployments = JSON.parse(depFile.slice(dStart, dEnd + 1));
    const match = deployments.filter((d) => d.projectId === project.id);
    const recent = match[match.length - 1];
    if (recent && recent.source?.sha === sha) {
      console.log(`✓ New deployment found:`);
      console.log(`    id:     ${recent.id}`);
      console.log(`    status: ${recent.status}`);
      console.log(`    sha:    ${recent.source?.sha}`);
      console.log(`    link:   http://localhost:4000/projects/${project.id}/deployments/${recent.id}`);
    } else {
      console.log(`? Most recent deployment for this project does not match sha ${sha.slice(0, 8)}…`);
      console.log(`    most recent: ${recent?.id} (sha=${recent?.source?.sha?.slice(0, 8) ?? 'n/a'})`);
    }
  } catch (err) {
    console.warn('Could not read deployments DB to confirm:', err.message);
  }
}
