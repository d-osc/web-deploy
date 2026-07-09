import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  EnvVarListResponse,
  EnvVarListItem,
  EnvVarScope,
  EnvVarSetRequest,
} from '@web-deploy/shared-types';
import { listEnvVarsByProject, replaceAllEnvVars, scopeOf } from '../db/env-vars.ts';
import { encrypt, decrypt } from '../crypto/aes.ts';
import { requireProjectAccess, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

function badRequest(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'bad_request', message };
  ctx.res.json(body, 400);
}

const KEY_RE = /^[A-Z_][A-Z0-9_]*$/;

export function registerEnvVarRoutes(api: ServerRouter): void {
  api.get('/api/projects/:id/env-vars', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.id as string;
    if (!(await requireProjectAccess(ctx, projectId, 'viewer'))) return;
    // Env-var values are sensitive — gated under `write` rather than `read`
    // so a read-only auditor PAT can't exfiltrate secrets. Keys + values both
    // require write scope here.
    if (!requirePatScope(ctx, 'write')) return;
    const stored = await listEnvVarsByProject(projectId);
    const vars: EnvVarListItem[] = stored.map((v) => ({
      id: v.id,
      key: v.key,
      value: decrypt(v.encryptedValue),
      scope: scopeOf(v),
      createdAt: v.createdAt,
    }));
    const response: EnvVarListResponse = { vars };
    ctx.res.json(response);
  });

  api.put('/api/projects/:id/env-vars', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const body = ctx.body as EnvVarSetRequest | undefined;
    if (!body?.vars || typeof body.vars !== 'object') {
      badRequest(ctx, 'vars object is required');
      return;
    }
    const entries = Object.entries(body.vars);
    const normalized: { key: string; value: string; scope: EnvVarScope }[] = [];
    for (const [key, raw] of entries) {
      let value: string;
      let scope: EnvVarScope = 'runtime';
      if (typeof raw === 'string') {
        value = raw;
      } else if (raw && typeof raw === 'object' && typeof raw.value === 'string') {
        value = raw.value;
        if (raw.scope === 'build' || raw.scope === 'runtime') scope = raw.scope;
        else if (raw.scope !== undefined) {
          badRequest(ctx, `invalid scope "${raw.scope}" for ${key} — must be 'runtime' or 'build'`);
          return;
        }
      } else {
        badRequest(ctx, `value for ${key} must be a string or {value, scope}`);
        return;
      }
      if (!KEY_RE.test(key)) {
        badRequest(
          ctx,
          `invalid key "${key}" — must match /^[A-Z_][A-Z0-9_]*$/`
        );
        return;
      }
      normalized.push({ key, value, scope });
    }
    const stored = await replaceAllEnvVars(
      projectId,
      normalized.map((n) => ({ key: n.key, encryptedValue: encrypt(n.value), scope: n.scope }))
    );
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'env_var.set',
      projectId,
      metadata: {
        keys: normalized.map((n) => ({ key: n.key, scope: n.scope })),
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] env_var.set:', err));
    const vars: EnvVarListItem[] = stored.map((v) => ({
      id: v.id,
      key: v.key,
      value: decrypt(v.encryptedValue),
      scope: scopeOf(v),
      createdAt: v.createdAt,
    }));
    const response: EnvVarListResponse = { vars };
    ctx.res.json(response);
  });
}
