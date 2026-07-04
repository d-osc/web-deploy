import { createHmac, timingSafeEqual } from 'node:crypto';
import type { GitProvider, PullRequestEvent } from '@web-deploy/shared-types';

export interface VerifyResult {
  ok: boolean;
  reason?: string;
}

/**
 * Verify a webhook request signature against the project secret.
 *
 * GitHub: HMAC-SHA256 of the raw body in the `X-Hub-Signature-256` header
 *   (format: `sha256=<hex>`). Also accepts legacy `X-Hub-Signature` (sha1).
 *
 * GitLab: plain token compare against the `X-Gitlab-Token` header.
 *
 * Always returns 200 OK to the caller to avoid leaking state — the caller is
 * responsible for the response; this helper just decides whether to act.
 */
export function verifyWebhookSignature(
  provider: GitProvider,
  headers: Record<string, string | string[] | undefined>,
  rawBody: Buffer | undefined,
  secret: string
): VerifyResult {
  if (!secret) return { ok: false, reason: 'no secret configured' };

  if (provider === 'github') {
    const sig256 = readHeader(headers, 'x-hub-signature-256');
    if (sig256) {
      const expected = sig256.startsWith('sha256=') ? sig256.slice('sha256='.length) : sig256;
      if (!rawBody) return { ok: false, reason: 'raw body missing' };
      const computed = createHmac('sha256', secret).update(rawBody).digest('hex');
      if (safeHexEqual(computed, expected)) return { ok: true };
      return { ok: false, reason: 'signature mismatch (sha256)' };
    }
    const sigV1 = readHeader(headers, 'x-hub-signature');
    if (sigV1) {
      const expected = sigV1.startsWith('sha1=') ? sigV1.slice('sha1='.length) : sigV1;
      if (!rawBody) return { ok: false, reason: 'raw body missing' };
      const computed = createHmac('sha1', secret).update(rawBody).digest('hex');
      if (safeHexEqual(computed, expected)) return { ok: true };
      return { ok: false, reason: 'signature mismatch (sha1)' };
    }
    return { ok: false, reason: 'missing X-Hub-Signature-256 header' };
  }

  if (provider === 'gitlab') {
    const token = readHeader(headers, 'x-gitlab-token');
    if (!token) return { ok: false, reason: 'missing X-Gitlab-Token header' };
    const a = Buffer.from(token);
    const b = Buffer.from(secret);
    if (a.length !== b.length) return { ok: false, reason: 'token mismatch' };
    if (timingSafeEqual(a, b)) return { ok: true };
    return { ok: false, reason: 'token mismatch' };
  }

  return { ok: false, reason: `unsupported provider` };
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const v = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(v)) return v[0];
  return v;
}

function safeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

export interface PushPayloadShape {
  ref?: string;
  after?: string;
  before?: string;
  repository?: { full_name?: string };
  project?: { web_url?: string };
  commits?: Array<{ id?: string; message?: string }>;
}

/**
 * Extract the pushed branch (without `refs/heads/` prefix), commit sha, and
 * head commit message from a GitHub/GitLab push payload.
 */
export function parsePushPayload(payload: unknown): {
  branch?: string;
  sha?: string;
  message?: string;
} {
  const p = payload as PushPayloadShape;
  const ref = p.ref ?? '';
  const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : undefined;
  const sha = p.after && p.after !== '0000000000000000000000000000000000000000' ? p.after : undefined;
  const lastCommit = Array.isArray(p.commits) && p.commits.length > 0 ? p.commits[p.commits.length - 1] : undefined;
  const message = lastCommit?.message;
  return { branch, sha, message };
}

/**
 * Generate a 32-byte random webhook secret, returned as 64 hex chars.
 */
export function generateWebhookSecret(): string {
  return crypto.getRandomValues(new Uint8Array(32)).reduce(
    (acc, b) => acc + b.toString(16).padStart(2, '0'),
    ''
  );
}

// --------------------------- Pull Request parsing ---------------------------

interface GitHubPullRequestPayload {
  action?: string;
  number?: number;
  pull_request?: {
    head?: { sha?: string; ref?: string };
    html_url?: string;
    title?: string;
  };
}

interface GitLabMergeRequestPayload {
  object_kind?: string;
  object_attributes?: {
    action?: string;
    iid?: number;
    last_commit?: { id?: string };
    url?: string;
    title?: string;
    source_branch?: string;
  };
}

/**
 * Parse a GitHub pull_request webhook payload into a PullRequestEvent.
 * Returns null if the payload shape is unrecognized or missing required fields.
 */
export function parseGitHubPullRequest(payload: unknown): PullRequestEvent | null {
  const p = payload as GitHubPullRequestPayload;
  if (!p || typeof p !== 'object') return null;
  const action = mapGitHubAction(p.action);
  if (!action) return null;
  if (typeof p.number !== 'number') return null;
  const pr = p.pull_request ?? {};
  const sha = pr.head?.sha;
  if (!sha) return null;
  return {
    provider: 'github',
    action,
    prNumber: p.number,
    sha,
    title: pr.title ?? `PR #${p.number}`,
    url: pr.html_url ?? '',
    sourceBranch: pr.head?.ref,
  };
}

/**
 * Parse a GitLab Merge Request Hook payload into a PullRequestEvent.
 * Returns null if the payload shape is unrecognized or missing required fields.
 */
export function parseGitLabMergeRequest(payload: unknown): PullRequestEvent | null {
  const p = payload as GitLabMergeRequestPayload;
  if (!p || typeof p !== 'object') return null;
  if (p.object_kind !== 'merge_request') return null;
  const action = mapGitLabAction(p.object_attributes?.action);
  if (!action) return null;
  const iid = p.object_attributes?.iid;
  if (typeof iid !== 'number') return null;
  const sha = p.object_attributes?.last_commit?.id;
  if (!sha) return null;
  return {
    provider: 'gitlab',
    action,
    prNumber: iid,
    sha,
    title: p.object_attributes?.title ?? `MR !${iid}`,
    url: p.object_attributes?.url ?? '',
    sourceBranch: p.object_attributes?.source_branch,
  };
}

function mapGitHubAction(
  raw: string | undefined
): PullRequestEvent['action'] | null {
  if (!raw) return null;
  if (raw === 'opened' || raw === 'reopened') return raw;
  if (raw === 'synchronize' || raw === 'closed') return raw;
  // labeled/unlabeled/assigned/etc → ignored
  return null;
}

function mapGitLabAction(
  raw: string | undefined
): PullRequestEvent['action'] | null {
  if (!raw) return null;
  // GitLab uses "open"/"close" verbs; "update" covers force-pushes & commits.
  if (raw === 'open') return 'opened';
  if (raw === 'reopen') return 'reopened';
  if (raw === 'update') return 'synchronize';
  if (raw === 'close') return 'closed';
  return null;
}
