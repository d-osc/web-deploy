import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  Project,
  WebhookConfig,
  RotateWebhookSecretResponse,
  ProvisionWebhookResponse,
} from '@web-deploy/shared-types';
import { listProjects, saveProjects } from '../db/projects.ts';
import { getUser } from '../db/users.ts';
import { createGitDeployment, createPreviewDeployment } from './deployments.ts';
import { requireProjectAccess, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import { triggerPreviewCleanup } from '../build-pipeline.ts';
import { decrypt } from '../crypto/aes.ts';
import {
  verifyWebhookSignature,
  parsePushPayload,
  parseGitHubPullRequest,
  parseGitLabMergeRequest,
  generateWebhookSecret,
} from '../webhooks/verify.ts';

function notFound(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'not_found', message };
  ctx.res.json(err, 404);
}

function badRequest(ctx: ServerRouteContext, message: string, code?: string): void {
  const err: ApiError = { error: code ?? 'bad_request', message };
  ctx.res.json(err, 400);
}

/**
 * Error shape returned by GitHub's REST API on most failures. We pull
 * `.message` out for the user-facing string and surface the request status
 * separately so the route handler can choose the right HTTP mapping.
 */
interface GitHubApiError {
  message?: string;
  errors?: Array<{ resource: string; code: string; field: string; message?: string }>;
}

/**
 * Common error → friendly message map for GitHub webhook API failures.
 * Keeps the dashboard's UI text consistent with what the underlying API
 * returned (auth expired, repo moved, etc.) instead of showing raw JSON.
 */
function friendlyGitHubWebhookError(status: number, body: GitHubApiError): string {
  if (status === 401 || status === 403) {
    return 'GitHub rejected the stored token — it may be expired or revoked. Reconnect via the dashboard "Import from GitHub" flow.';
  }
  if (status === 404) {
    return 'Repo not found, or the connected GitHub account lacks admin access to it.';
  }
  if (status === 422) {
    const detail = body.errors?.[0]?.message ?? body.message ?? 'validation failed';
    return `GitHub rejected the webhook config: ${detail}`;
  }
  return body.message ?? `GitHub API returned HTTP ${status}`;
}

/**
 * Construct the public webhook URL. The dashboard and CLI both know their own
 * origin, so the server just echoes the Host header. Falls back to a generic
 * placeholder if Host is missing.
 */
function webhookUrl(req: ServerRouteContext['req'], projectId: string): string {
  const hostHeader = req.headers.host;
  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
  if (!host) return `https://<your-server>/api/projects/${projectId}/webhook`;
  // Trust the dev/proxy convention — 4000 is the control-plane port; in
  // production behind TLS-terminating proxy, assume https since the user is
  // expected to expose the webhook publicly.
  const proto = req.headers['x-forwarded-proto'] ?? (host.startsWith('localhost') ? 'http' : 'https');
  const scheme = Array.isArray(proto) ? proto[0] : proto;
  return `${scheme}://${host}/api/projects/${projectId}/webhook`;
}

function buildConfig(req: ServerRouteContext['req'], project: Project): WebhookConfig {
  const provider = project.gitSource.provider;
  // For 'custom' (raw git URL), infer the recommended event format from the
  // URL host so the dashboard shows the right copy ("push, pull_request" for
  // github.com URLs, "Push Hook, Merge Request Hook" for gitlab.com). Hosts
  // we don't recognize fall back to GitHub format — the most common case.
  const inferred = provider === 'custom' ? inferFormatFromUrl(project.gitSource.repo) : null;
  const eventFormat = provider === 'github' ? 'github'
    : provider === 'gitlab' ? 'gitlab'
    : inferred ?? 'github';
  return {
    provider,
    url: webhookUrl(req, project.id),
    secret: project.webhookSecret ?? '',
    branch: project.gitSource.branch,
    contentType: 'application/json',
    events:
      eventFormat === 'github'
        ? ['push', 'pull_request']
        : ['Push Hook', 'Merge Request Hook'],
  };
}

/**
 * Sniff the recommended webhook format from a raw git URL. Used only for
 * 'custom'-provider projects (Git clone tab) so the dashboard can show
 * host-appropriate setup instructions. Returns null for unknown hosts.
 */
function inferFormatFromUrl(url: string): 'github' | 'gitlab' | null {
  try {
    const host = new URL(url).host.toLowerCase();
    if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
    if (host === 'gitlab.com' || host.endsWith('.gitlab.com')) return 'gitlab';
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolve to a GitHub `owner/repo` slug for the auto-provision flow. Returns
 * null for non-GitHub projects (provider=gitlab or custom-host-not-github).
 *
 * GitHub-tab projects: repo is already `owner/repo` — return as-is.
 * Custom-tab projects with github.com URL: parse `owner/repo` from the full
 * URL the user pasted (strip protocol, trailing slash, optional .git suffix,
 * optional query/hash). Reject anything that doesn't end up with exactly two
 * non-empty path segments.
 */
function resolveGitHubRepo(git: { provider: string; repo: string }): string | null {
  if (git.provider === 'github') {
    return git.repo || null;
  }
  if (git.provider === 'custom') {
    if (!inferFormatFromUrl(git.repo)) return null;
    try {
      const u = new URL(git.repo);
      // Strip leading + trailing slashes, then split into segments.
      const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
      // Optional `.git` suffix on the last segment — strip it.
      if (parts.length === 2 && parts[0] && parts[1]) {
        const last = parts[1].replace(/\.git$/i, '');
        if (last) return `${parts[0]}/${last}`;
      }
      return null;
    } catch {
      return null;
    }
  }
  return null;
}

export function registerWebhookRoutes(api: ServerRouter): void {
  // GET /api/projects/:id/webhook — JWT-authed. Returns the URL, secret, and
  // instructions for pasting into the git provider's webhook UI.
  api.get('/api/projects/:id/webhook', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    if (!(await requireProjectAccess(ctx, id, 'viewer'))) return;
    if (!requirePatScope(ctx, 'read')) return;
    const projects = await listProjects();
    const project = projects.find((p) => p.id === id);
    if (!project) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    if (!project.webhookSecret) {
      // Backfill secret for projects created before this slice shipped.
      project.webhookSecret = generateWebhookSecret();
      const next = projects.map((p) => (p.id === id ? project : p));
      await saveProjects(next);
    }
    ctx.res.json(buildConfig(ctx.req, project));
  });

  // POST /api/projects/:id/webhook/rotate — JWT-authed. Generates a new secret
  // and persists it. The git provider's webhook UI must be updated with the
  // new secret.
  api.post(
    '/api/projects/:id/webhook/rotate-secret',
    async (ctx: ServerRouteContext) => {
      const id = ctx.params.id as string;
      const user = await requireProjectAccess(ctx, id, 'collaborator');
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;
      const projects = await listProjects();
      const project = projects.find((p) => p.id === id);
      if (!project) {
        notFound(ctx, `project ${id} not found`);
        return;
      }
      const updated: Project = {
        ...project,
        webhookSecret: generateWebhookSecret(),
      };
      const next = projects.map((p) => (p.id === id ? updated : p));
      await saveProjects(next);
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'webhook.rotate_secret',
        projectId: id,
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] webhook.rotate_secret:', err));
      const response: RotateWebhookSecretResponse = {
        secret: updated.webhookSecret!,
      };
      ctx.res.json(response);
    }
  );

  // POST /api/projects/:id/webhook/provision — JWT-authed. Uses the calling
  // user's stored GitHub OAuth token (from the "Import from GitHub" flow) to
  // call GitHub's `POST /repos/{owner}/{repo}/hooks` API and register the
  // webhook on the user's behalf. Skips creation if a webhook with the same
  // payload URL already exists on the repo (idempotent re-runs).
  //
  // Why this exists: per-project manual webhook setup is the #1 friction
  // point for push-to-deploy. We already have a stored admin-scope token for
  // the dashboard's repo picker, so reusing it to register the webhook is a
  // one-click win — no copy/paste of URL + secret, no GitHub UI hunting.
  //
  // Required body: { publicUrl: string } — the URL GitHub should call. This
  // MUST be publicly reachable (cloudflared/ngrok tunnel in dev, real domain
  // in prod). localhost will not work. The route appends
  // `/api/projects/:id/webhook` to the provided origin.
  //
  // Errors land in ApiError.message — the route maps common GitHub failures
  // to friendly hints via `friendlyGitHubWebhookError`. ApiError.code may be
  // 'github_not_connected' (no token stored), 'token_decrypt_failed',
  // 'invalid_public_url', 'github_api_failed', or 'repo_not_github'.
  api.post(
    '/api/projects/:id/webhook/provision',
    async (ctx: ServerRouteContext) => {
      const id = ctx.params.id as string;
      const user = await requireProjectAccess(ctx, id, 'collaborator');
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;

      const projects = await listProjects();
      const project = projects.find((p) => p.id === id);
      if (!project) {
        notFound(ctx, `project ${id} not found`);
        return;
      }
      // Resolve the GitHub "owner/repo" identifier. For GitHub-tab projects this
      // is just `gitSource.repo`. For Git-clone projects (provider='custom')
      // the user pasted a full URL, so we parse owner/repo out of it — but
      // only when the host is actually github.com. Self-hosted Gitea etc.
      // can't be auto-provisioned (we have no token for those hosts).
      const repo = resolveGitHubRepo(project.gitSource);
      if (!repo) {
        badRequest(
          ctx,
          project.gitSource.provider === 'custom'
            ? 'auto provisioning only supports github.com URLs — for other hosts, set up the webhook manually on your git host.'
            : 'auto provisioning only supports GitHub projects — set up GitLab/custom webhooks manually.',
          'repo_not_github'
        );
        return;
      }
      if (!project.webhookSecret) {
        badRequest(ctx, 'project has no webhook secret — generate one first via Rotate secret.');
        return;
      }

      // Resolve public URL from body. We require it explicitly because the
      // server can't reliably infer what URL GitHub should call — the user's
      // browser-originating request typically arrives with `Host: localhost:4000`,
      // which GitHub cannot reach. Forcing the user to type the URL also
      // doubles as a sanity check that they have a working tunnel configured.
      const body = (ctx.body ?? {}) as { publicUrl?: unknown };
      const rawUrl = typeof body.publicUrl === 'string' ? body.publicUrl.trim() : '';
      if (!rawUrl) {
        badRequest(
          ctx,
          'publicUrl is required (e.g. https://your-tunnel.example.com). localhost will not work for GitHub delivery.',
          'invalid_public_url'
        );
        return;
      }
      let origin: string;
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new Error('protocol must be http: or https:');
        }
        origin = `${parsed.protocol}//${parsed.host}`;
      } catch {
        badRequest(
          ctx,
          `publicUrl '${rawUrl}' is not a valid URL.`,
          'invalid_public_url'
        );
        return;
      }
      const targetUrl = `${origin}/api/projects/${id}/webhook`;

      // Fetch the calling user's stored GitHub token. The token is scoped to
      // `repo` (see githubAdapter.reposAuthUrl) which grants webhook creation
      // on repos the user can admin. We re-decrypt on each call rather than
      // caching — keeping the in-memory surface small.
      const userRecord = await getUser(user.id);
      if (!userRecord?.githubRepoAccessToken) {
        ctx.res.json(
          {
            error: 'github_not_connected',
            message:
              'Your dashboard account is not connected to GitHub. Use "Import from GitHub" once to grant repo scope, then retry.',
          },
          400
        );
        return;
      }
      let token: string;
      try {
        token = decrypt(userRecord.githubRepoAccessToken);
      } catch {
        ctx.res.json(
          {
            error: 'token_decrypt_failed',
            message: 'Could not decrypt the stored GitHub token. Reconnect via "Import from GitHub".',
          },
          500
        );
        return;
      }

      const ghHeaders: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'web-deploy-control-plane',
      };

      // List existing hooks so we can dedupe by URL — re-creating the same
      // webhook would either fail with 422 (GitHub) or silently add a second
      // delivery. Both are noisy; dedupe first.
      let existing: Array<{ id: number; config?: { url?: string }; active?: boolean; events?: string[] }> = [];
      try {
        const listRes = await fetch(`https://api.github.com/repos/${repo}/hooks?per_page=100`, {
          headers: ghHeaders,
        });
        if (listRes.ok) {
          existing = (await listRes.json()) as typeof existing;
        } else if (listRes.status === 404 || listRes.status === 403) {
          const errBody = (await listRes.json()) as GitHubApiError;
          ctx.res.json(
            {
              error: 'github_api_failed',
              message: friendlyGitHubWebhookError(listRes.status, errBody),
            },
            422
          );
          return;
        }
        // Other non-OK: fall through with empty list; create attempt will
        // surface the actual error.
      } catch (err) {
        ctx.res.json(
          {
            error: 'github_api_failed',
            message: `Could not reach GitHub API: ${(err as Error).message}`,
          },
          502
        );
        return;
      }

      const dupe = existing.find((h) => h.config?.url === targetUrl);
      if (dupe) {
        void appendEvent({
          actorUserId: user.id,
          actorUsername: user.username,
          action: 'webhook.provision',
          projectId: id,
          metadata: { deduped: true, githubHookId: dupe.id, url: targetUrl },
          ipAddress: clientIp(ctx.req),
        }).catch((err) => console.error('[audit] webhook.provision:', err));
        const response: ProvisionWebhookResponse = {
          ok: true,
          deduped: true,
          githubHookId: dupe.id,
          url: targetUrl,
          events: dupe.events ?? ['push'],
          active: dupe.active ?? true,
        };
        ctx.res.json(response, 200);
        return;
      }

      // Create the webhook. Content type 'json' so we can verify HMAC against
      // the raw body; secret from project record; insecure_ssl '0' to require
      // TLS (we dev-tunnel through HTTPS endpoints anyway).
      const createRes = await fetch(`https://api.github.com/repos/${repo}/hooks`, {
        method: 'POST',
        headers: { ...ghHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          config: {
            url: targetUrl,
            content_type: 'json',
            secret: project.webhookSecret,
            insecure_ssl: '0',
          },
          events: ['push'],
          active: true,
        }),
      });
      const created = (await createRes.json()) as {
        id?: number;
        active?: boolean;
        events?: string[];
        config?: { url?: string };
      } & GitHubApiError;
      if (!createRes.ok) {
        ctx.res.json(
          {
            error: 'github_api_failed',
            message: friendlyGitHubWebhookError(createRes.status, created),
          },
          createRes.status === 401 || createRes.status === 403 ? 422 : 502
        );
        return;
      }

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'webhook.provision',
        projectId: id,
        metadata: { githubHookId: created.id, url: targetUrl },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] webhook.provision:', err));

      const response: ProvisionWebhookResponse = {
        ok: true,
        deduped: false,
        githubHookId: created.id ?? 0,
        url: targetUrl,
        events: created.events ?? ['push'],
        active: created.active ?? true,
      };
      ctx.res.json(response, 201);
    }
  );

  // POST /api/projects/:id/webhook — PUBLIC endpoint, no JWT. Verified by
  // signature. Always returns 200 OK to avoid leaking information.
  api.post('/api/projects/:id/webhook', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const projects = await listProjects();
    const project = projects.find((p) => p.id === id);

    // Always 200 OK regardless of failure. If project is missing, still 200
    // so a misconfigured webhook doesn't leak existence.
    if (!project || !project.webhookSecret) {
      ctx.res.json({ ok: true, status: 'ignored' });
      return;
    }

    const verify = verifyWebhookSignature(
      project.gitSource.provider,
      ctx.headers,
      (ctx.req as { rawBody?: Buffer }).rawBody,
      project.webhookSecret
    );
    if (!verify.ok) {
      console.warn(
        `[webhook] ${project.gitSource.provider} signature check failed for project ${id}: ${verify.reason}`
      );
      ctx.res.json({ ok: true, status: 'ignored' });
      return;
    }
    // Custom-provider unsigned acceptance is logged so the audit trail makes
    // the security trade-off visible — anyone hitting the webhook URL can
    // trigger a deploy of an existing sha, so we want a record of which
    // deliveries were signature-less.
    if (project.gitSource.provider === 'custom' && verify.reason === 'unsigned (custom provider)') {
      void appendEvent({
        actorUserId: 'system',
        actorUsername: 'system',
        action: 'webhook.delivery_unsigned',
        projectId: id,
        metadata: { reason: verify.reason },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] webhook.delivery_unsigned:', err));
    }

    // Resolve the *event format* (github vs gitlab) for dispatch. For projects
    // created via the GitHub or GitLab OAuth tabs this is just the project's
    // provider. For 'custom' (raw URL via "Git clone" tab) we sniff the event
    // headers: GitHub sends `x-github-event`, GitLab sends `x-gitlab-event`.
    // If neither header is present (e.g. self-hosted Gitea without event
    // headers) we assume push and let parsePushPayload extract the branch.
    const projectProvider = project.gitSource.provider;
    const ghEventHeader = readHeader(ctx.headers, 'x-github-event');
    const glEventHeader = readHeader(ctx.headers, 'x-gitlab-event');
    const eventFormat: 'github' | 'gitlab' | null =
      projectProvider === 'github' || ghEventHeader
        ? 'github'
        : projectProvider === 'gitlab' || glEventHeader
          ? 'gitlab'
          : null;
    const eventType = eventFormat === 'github'
      ? ghEventHeader
      : eventFormat === 'gitlab'
        ? glEventHeader
        : undefined;

    // Dispatch PR events first — they have their own payload shape + lifecycle.
    const isGitHubPr = eventFormat === 'github' && eventType === 'pull_request';
    const isGitLabMr = eventFormat === 'gitlab' && eventType === 'Merge Request Hook';
    if (isGitHubPr || isGitLabMr) {
      const prEvent = isGitHubPr
        ? parseGitHubPullRequest(ctx.body)
        : parseGitLabMergeRequest(ctx.body);
      if (!prEvent) {
        ctx.res.json({ ok: true, status: 'ignored (unparsable PR payload)' });
        return;
      }
      try {
        if (prEvent.action === 'closed') {
          const removed = await triggerPreviewCleanup(project.id, prEvent.prNumber);
          console.log(
            `[webhook] ${eventFormat} PR close #${prEvent.prNumber} on project ${project.id} → destroyed ${removed} preview(s)`
          );
          ctx.res.json({
            ok: true,
            status: removed > 0 ? 'destroyed' : 'no previews',
            prNumber: prEvent.prNumber,
          });
          return;
        }
        const deployment = await createPreviewDeployment(project, prEvent);
        console.log(
          `[webhook] ${eventFormat} PR ${prEvent.action} #${prEvent.prNumber} on project ${project.id} → preview ${deployment.id} (sha ${prEvent.sha.slice(0, 7)})`
        );
        ctx.res.json({
          ok: true,
          status: 'preview-deploying',
          deploymentId: deployment.id,
          prNumber: prEvent.prNumber,
          sha: prEvent.sha,
        });
      } catch (err) {
        console.error(`[webhook] preview handling failed for project ${id}:`, err);
        ctx.res.json({ ok: true, status: 'error', message: (err as Error).message });
      }
      return;
    }

    if (eventFormat === 'github' && eventType && eventType !== 'push') {
      ctx.res.json({ ok: true, status: `ignored (${eventType})` });
      return;
    }
    if (eventFormat === 'gitlab' && eventType && eventType !== 'Push Hook') {
      ctx.res.json({ ok: true, status: `ignored (${eventType})` });
      return;
    }

    const parsed = parsePushPayload(ctx.body);
    if (!parsed.branch) {
      ctx.res.json({ ok: true, status: 'ignored (no ref)' });
      return;
    }
    if (parsed.branch !== project.gitSource.branch) {
      ctx.res.json({
        ok: true,
        status: `ignored (branch ${parsed.branch} ≠ ${project.gitSource.branch})`,
      });
      return;
    }

    const sha = parsed.sha ?? 'HEAD';
    try {
      const deployment = await createGitDeployment(project, sha, 'git', {
        // Subject line only — the payload's `message` may include a body
        // separated by `\n\n`; truncating keeps the deployment card tidy.
        commitMessage: parsed.message ? parsed.message.split('\n')[0]?.trim() : undefined,
        commitAuthor: parsed.author,
      });
      console.log(
        `[webhook] ${eventFormat ?? 'custom'} push on project ${id} → deployment ${deployment.id} (sha ${sha.slice(0, 7)}${parsed.author ? ` by ${parsed.author}` : ''})`
      );
      ctx.res.json({ ok: true, status: 'deploying', deploymentId: deployment.id, sha });
    } catch (err) {
      console.error(`[webhook] deployment creation failed for project ${id}:`, err);
      ctx.res.json({ ok: true, status: 'error', message: (err as Error).message });
    }
  });
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const v = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(v)) return v[0];
  return v;
}
