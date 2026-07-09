import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  VcsTokenStatus,
  VcsTokenSetRequest,
} from '@web-deploy/shared-types';
import { listProjects } from '../db/projects.ts';
import { getVcsToken, saveVcsToken, deleteVcsToken } from '../db/vcs-tokens.ts';
import { encrypt } from '../crypto/aes.ts';
import { requireProjectAccess, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

function notFound(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'not_found', message };
  ctx.res.json(err, 404);
}

function badRequest(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'bad_request', message };
  ctx.res.json(err, 400);
}

export function registerVcsTokenRoutes(api: ServerRouter): void {
  // GET /api/projects/:id/vcs-token — JWT-authed. Returns whether a token is
  // configured for the project. Never returns the token itself.
  api.get('/api/projects/:id/vcs-token', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    if (!(await requireProjectAccess(ctx, id, 'viewer'))) return;
    if (!requirePatScope(ctx, 'read')) return;
    const projects = await listProjects();
    const project = projects.find((p) => p.id === id);
    if (!project) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    const stored = await getVcsToken(id);
    const status: VcsTokenStatus = {
      provider: project.gitSource.provider,
      configured: Boolean(stored),
    };
    ctx.res.json(status);
  });

  // PUT /api/projects/:id/vcs-token — JWT-authed. Stores the PAT (encrypted at
  // rest with the same AES-256-GCM key as env-vars).
  api.put('/api/projects/:id/vcs-token', async (ctx: ServerRouteContext) => {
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
    const body = ctx.body as VcsTokenSetRequest | undefined;
    if (!body?.token || typeof body.token !== 'string' || body.token.length < 4) {
      badRequest(ctx, 'token must be a non-empty string (min 4 chars)');
      return;
    }
    await saveVcsToken(id, project.gitSource.provider, encrypt(body.token));
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'vcs_token.set',
      projectId: id,
      metadata: { provider: project.gitSource.provider },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] vcs_token.set:', err));
    const status: VcsTokenStatus = {
      provider: project.gitSource.provider,
      configured: true,
    };
    ctx.res.json(status);
  });

  // DELETE /api/projects/:id/vcs-token — JWT-authed. Clears the stored PAT.
  api.delete('/api/projects/:id/vcs-token', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    await deleteVcsToken(id);
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'vcs_token.unset',
      projectId: id,
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] vcs_token.unset:', err));
    ctx.res.writeHead(204);
    ctx.res.end();
  });
}
