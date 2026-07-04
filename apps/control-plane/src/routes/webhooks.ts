import { type ServerRouter, type ServerRouteContext } from 'elit/server';
import type {
  ApiError,
  Project,
  WebhookConfig,
  RotateWebhookSecretResponse,
} from '@web-deploy/shared-types';
import { listProjects, saveProjects } from '../db/projects.ts';
import { createGitDeployment, createPreviewDeployment } from './deployments.ts';
import { requireProjectAccess, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import { triggerPreviewCleanup } from '../build-pipeline.ts';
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
  return {
    provider,
    url: webhookUrl(req, project.id),
    secret: project.webhookSecret ?? '',
    branch: project.gitSource.branch,
    contentType: 'application/json',
    events:
      provider === 'github'
        ? ['push', 'pull_request']
        : ['Push Hook', 'Merge Request Hook'],
  };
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

    const provider = project.gitSource.provider;
    const eventType =
      provider === 'github'
        ? readHeader(ctx.headers, 'x-github-event')
        : readHeader(ctx.headers, 'x-gitlab-event');

    // Dispatch PR events first — they have their own payload shape + lifecycle.
    const isGitHubPr = provider === 'github' && eventType === 'pull_request';
    const isGitLabMr = provider === 'gitlab' && eventType === 'Merge Request Hook';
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
            `[webhook] ${provider} PR close #${prEvent.prNumber} on project ${project.id} → destroyed ${removed} preview(s)`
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
          `[webhook] ${provider} PR ${prEvent.action} #${prEvent.prNumber} on project ${project.id} → preview ${deployment.id} (sha ${prEvent.sha.slice(0, 7)})`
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

    if (provider === 'github' && eventType && eventType !== 'push') {
      ctx.res.json({ ok: true, status: `ignored (${eventType})` });
      return;
    }
    if (provider === 'gitlab' && eventType && eventType !== 'Push Hook') {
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
      const deployment = await createGitDeployment(project, sha);
      console.log(
        `[webhook] ${provider} push on project ${id} → deployment ${deployment.id} (sha ${sha.slice(0, 7)})`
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
