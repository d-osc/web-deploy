import type { GitProvider } from '@web-deploy/shared-types';

export type CommitState = 'pending' | 'success' | 'failure' | 'error';

const CONTEXT = 'web-deploy / preview';

interface ReportInput {
  provider: GitProvider;
  /** e.g. "owner/repo" (GitHub) or "group/sub/repo" (GitLab). */
  repo: string;
  sha: string;
  state: CommitState;
  targetUrl?: string;
  description: string;
  token: string;
}

const GH_API = 'https://api.github.com';
const GL_API = 'https://gitlab.com';

/**
 * Report a commit status to the git provider. Throws on non-2xx so callers
 * can log. Both APIs accept similar shapes; we map state names appropriately.
 *
 * GitHub states: pending | success | failure | error
 * GitLab states: pending | running | success | failed  (we map: pending→pending,
 *   success→success, failure/error→failed, and "running" isn't used here)
 */
export async function reportCommitStatus(input: ReportInput): Promise<void> {
  if (input.provider === 'github') {
    await reportGitHub(input);
    return;
  }
  if (input.provider === 'gitlab') {
    await reportGitLab(input);
    return;
  }
  // 'custom' (raw git URL) has no upstream API to post status to — silently
  // skip. Build/deploy status is still visible in the dashboard's deployment
  // list, just not pushed back to a host that doesn't know about us.
  if (input.provider === 'custom') {
    return;
  }
  // 'bitbucket' status reporting is not wired in v1 — same silent-skip as
  // 'custom'. The deploy list + live logs still surface build/deploy state.
  // Wiring this up would need POST
  // /2.0/repositories/<workspace>/<repo>/commit/<sha>/statuses/build with
  // state mapping (pending→INPROGRESS, success→SUCCESSFUL, failure/error→FAILED).
  if (input.provider === 'bitbucket') {
    return;
  }
  throw new Error(`Unsupported provider: ${input.provider satisfies never}`);
}

async function reportGitHub(input: ReportInput): Promise<void> {
  const url = `${GH_API}/repos/${input.repo}/statuses/${input.sha}`;
  const state = input.state; // pending|success|failure|error — matches GH
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      Authorization: `Bearer ${input.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      state,
      target_url: input.targetUrl,
      description: input.description.slice(0, 140),
      context: CONTEXT,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub status API ${res.status}: ${text.slice(0, 200)}`);
  }
}

async function reportGitLab(input: ReportInput): Promise<void> {
  // GitLab requires URL-encoded project path.
  const projectId = encodeURIComponent(input.repo);
  const url = `${GL_API}/api/v4/projects/${projectId}/statuses/${input.sha}`;
  // Map our unified states onto GitLab's vocabulary.
  const stateMap: Record<CommitState, string> = {
    pending: 'pending',
    success: 'success',
    failure: 'failed',
    error: 'failed',
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'PRIVATE-TOKEN': input.token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      state: stateMap[input.state],
      target_url: input.targetUrl,
      description: input.description.slice(0, 140),
      name: CONTEXT,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitLab status API ${res.status}: ${text.slice(0, 200)}`);
  }
}
