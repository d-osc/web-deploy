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
 * Custom (raw git URL pasted via "Git clone" tab): signature is OPTIONAL.
 *   - If GitHub-style signature header is present, verify with HMAC-SHA256
 *     (lets a user pasting a github.com URL keep signature security for free).
 *   - If GitLab-style token header is present, verify as plain token.
 *   - If neither is present, accept UNSIGNED — see `verifyCustomProvider` for
 *     the security trade-off. The webhook is then processed without proof of
 *     origin. Only enable this for custom-provider projects.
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
    return verifyGitHub(headers, rawBody, secret);
  }

  if (provider === 'gitlab') {
    return verifyGitLab(headers, secret);
  }

  if (provider === 'custom') {
    return verifyCustomProvider(headers, rawBody, secret);
  }

  return { ok: false, reason: `unsupported provider` };
}

function verifyGitHub(
  headers: Record<string, string | string[] | undefined>,
  rawBody: Buffer | undefined,
  secret: string
): VerifyResult {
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

function verifyGitLab(
  headers: Record<string, string | string[] | undefined>,
  secret: string
): VerifyResult {
  const token = readHeader(headers, 'x-gitlab-token');
  if (!token) return { ok: false, reason: 'missing X-Gitlab-Token header' };
  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return { ok: false, reason: 'token mismatch' };
  if (timingSafeEqual(a, b)) return { ok: true };
  return { ok: false, reason: 'token mismatch' };
}

/**
 * Custom-provider verification: opportunistically check whatever signature
 * headers arrive. GitHub-clone → HMAC-SHA256, GitLab-clone → plain token,
 * anything else (Gitea, Bitbucket, sourcehut, …) → accept UNSIGNED.
 *
 * Security trade-off accepted by the project owner when they choose the
 * "Git clone" tab with a non-GitHub/GitLab URL: anyone who learns the
 * webhook URL can trigger a deploy of any commit sha that exists in the
 * repo. They can't inject code (sha must resolve in the real repo), but
 * they can force redeploys / revert to older shas. The route's caller is
 * expected to log unsigned acceptance so the audit trail stays honest.
 */
function verifyCustomProvider(
  headers: Record<string, string | string[] | undefined>,
  rawBody: Buffer | undefined,
  secret: string
): VerifyResult {
  // GitHub-format signature present → verify as GitHub (sha256 preferred, sha1 fallback)
  if (readHeader(headers, 'x-hub-signature-256') || readHeader(headers, 'x-hub-signature')) {
    return verifyGitHub(headers, rawBody, secret);
  }
  // GitLab-format token present → verify as GitLab
  if (readHeader(headers, 'x-gitlab-token')) {
    return verifyGitLab(headers, secret);
  }
  // No recognized signature headers — accept. Caller should audit-log this.
  return { ok: true, reason: 'unsigned (custom provider)' };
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
  // Both GitHub and GitLab send a `commits` array with the newest commit LAST.
  // Each commit has at minimum an `id` (sha), `message`, and `author` object.
  // We also tolerate `head_commit` (GitHub) as a fallback for the head commit
  // when `commits` is empty (force-push deletions, etc).
  commits?: Array<{
    id?: string;
    message?: string;
    author?: { name?: string; username?: string; email?: string };
  }>;
  head_commit?: { id?: string; message?: string; author?: { name?: string; username?: string } };
  /** GitLab pusher; GitHub uses `pusher.name` (not used here yet). */
  user_name?: string;
  pusher?: { name?: string; email?: string };
}

/**
 * Extract the pushed branch (without `refs/heads/` prefix), commit sha, head
 * commit message, and author display name from a GitHub/GitLab push payload.
 *
 * The "newest" commit is the LAST element of the `commits` array on both
 * providers. We fall back to `head_commit` if `commits` is empty (GitHub
 * sometimes sends `head_commit` only on force-pushes where the array is
 * truncated).
 */
export function parsePushPayload(payload: unknown): {
  branch?: string;
  sha?: string;
  message?: string;
  author?: string;
} {
  const p = payload as PushPayloadShape;
  const ref = p.ref ?? '';
  const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : undefined;
  const sha = p.after && p.after !== '0000000000000000000000000000000000000000' ? p.after : undefined;
  const lastCommit = Array.isArray(p.commits) && p.commits.length > 0 ? p.commits[p.commits.length - 1] : undefined;
  const head = lastCommit ?? p.head_commit;
  const message = head?.message;
  // Prefer author.name (both providers populate it). Fall back to username,
  // then to GitLab's top-level `user_name` (pusher identity), then GitHub's
  // `pusher.name`. Always end up with something useful even on stripped payloads.
  const author =
    head?.author?.name ??
    head?.author?.username ??
    p.user_name ??
    p.pusher?.name;
  return { branch, sha, message, author };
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
