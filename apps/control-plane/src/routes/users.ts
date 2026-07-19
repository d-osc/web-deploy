import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  ResourceLimits,
  UserListResponse,
} from '@web-deploy/shared-types';
import { RUNTIME_RESOURCE_LIMITS } from '../quotas/defaults.ts';
import { requireAdmin, requirePatScope } from '../auth/authorize.ts';
import {
  listUsers,
  setActive,
  setAdmin,
  getUser,
  patchUser,
} from '../db/users.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

/**
 * Admin-only user management routes. Instance admins can list users, toggle
 * admin status, and activate/deactivate accounts. The first admin is
 * bootstrapped via claim-admin; subsequent promotions go through here.
 */
export function registerUserRoutes(api: ServerRouter): void {
  // GET /api/users — list all users.
  api.get('/api/users', async (ctx: ServerRouteContext) => {
    const admin = requireAdmin(ctx);
    if (!admin) return;
    if (!requirePatScope(ctx, 'read')) return;
    const users = (await listUsers()).map((user) => {
      const { twoFactorSecret: _secret, twoFactorPendingSecret: _pending, ...safe } = user;
      return safe;
    });
    const response: UserListResponse = { users };
    ctx.res.json(response);
  });

  // POST /api/users/:id/admin — toggle isAdmin. Body: { isAdmin: boolean }.
  // Cannot demote yourself (locks the instance out), and cannot demote the
  // last remaining admin (same risk).
  api.post('/api/users/:id/admin', async (ctx: ServerRouteContext) => {
    const admin = requireAdmin(ctx);
    if (!admin) return;
    if (!requirePatScope(ctx, 'admin')) return;

    const id = String(ctx.params.id ?? '');
    const body = ctx.body as { isAdmin?: unknown } | undefined;
    const nextIsAdmin = body?.isAdmin === true;

    const target = await getUser(id);
    if (!target) {
      const err: ApiError = { error: 'not_found', message: 'user not found' };
      ctx.res.json(err, 404);
      return;
    }

    // No-op if already in the requested state.
    if (target.isAdmin === nextIsAdmin) {
      ctx.res.json({ user: target });
      return;
    }

    // Promoting is always allowed; demoting has safety rails.
    if (!nextIsAdmin) {
      if (id === admin.id) {
        const err: ApiError = {
          error: 'bad_request',
          message: 'cannot revoke your own admin role',
        };
        ctx.res.json(err, 400);
        return;
      }
      const allUsers = await listUsers();
      const activeAdmins = allUsers.filter((u) => u.isAdmin && u.active);
      if (activeAdmins.length <= 1) {
        const err: ApiError = {
          error: 'bad_request',
          message: 'cannot demote the last active admin',
        };
        ctx.res.json(err, 400);
        return;
      }
    }

    const updated = await setAdmin(id, nextIsAdmin);
    void appendEvent({
      actorUserId: admin.id,
      actorUsername: admin.username,
      action: nextIsAdmin ? 'user.promote' : 'user.demote',
      targetUserId: id,
      metadata: { username: updated.username },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] user promote/demote:', err));
    ctx.res.json({ user: updated });
  });

  // POST /api/users/:id/activate — re-enable a deactivated account.
  api.post('/api/users/:id/activate', async (ctx: ServerRouteContext) => {
    const admin = requireAdmin(ctx);
    if (!admin) return;
    if (!requirePatScope(ctx, 'admin')) return;
    const id = String(ctx.params.id ?? '');
    const target = await getUser(id);
    if (!target) {
      const err: ApiError = { error: 'not_found', message: 'user not found' };
      ctx.res.json(err, 404);
      return;
    }
    const updated = await setActive(id, true);
    void appendEvent({
      actorUserId: admin.id,
      actorUsername: admin.username,
      action: 'user.activate',
      targetUserId: id,
      metadata: { username: updated.username },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] user.activate:', err));
    ctx.res.json({ user: updated });
  });

  // POST /api/users/:id/deactivate — disable login for this account. They
  // still appear in lists but OAuth login + PAT auth short-circuit to 401.
  // Cannot deactivate yourself.
  api.post('/api/users/:id/deactivate', async (ctx: ServerRouteContext) => {
    const admin = requireAdmin(ctx);
    if (!admin) return;
    if (!requirePatScope(ctx, 'admin')) return;
    const id = String(ctx.params.id ?? '');
    if (id === admin.id) {
      const err: ApiError = {
        error: 'bad_request',
        message: 'cannot deactivate your own account',
      };
      ctx.res.json(err, 400);
      return;
    }
    const target = await getUser(id);
    if (!target) {
      const err: ApiError = { error: 'not_found', message: 'user not found' };
      ctx.res.json(err, 404);
      return;
    }
    const updated = await setActive(id, false);
    void appendEvent({
      actorUserId: admin.id,
      actorUsername: admin.username,
      action: 'user.deactivate',
      targetUserId: id,
      metadata: { username: updated.username },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] user.deactivate:', err));
    ctx.res.json({ user: updated });
  });

  // PATCH /api/users/:id/resource-limits — admin override of a user's
  // per-deploy + aggregate resource ceilings. Body is a Partial<ResourceLimits>;
  // absent fields inherit the current effective value (admin override if set,
  // otherwise platform default), so an admin can patch a single field without
  // having to resend the whole record. Sending `{}` is a no-op.
  //
  // Passing a field explicitly to `null` resets it to the platform default —
  // this is how an admin lifts a custom override. (Achieved by omitting
  // resourceLimits on the patch when every field is null — see below.)
  api.patch('/api/users/:id/resource-limits', async (ctx: ServerRouteContext) => {
    const admin = requireAdmin(ctx);
    if (!admin) return;
    if (!requirePatScope(ctx, 'admin')) return;
    const id = String(ctx.params.id ?? '');
    const target = await getUser(id);
    if (!target) {
      const err: ApiError = { error: 'not_found', message: 'user not found' };
      ctx.res.json(err, 404);
      return;
    }

    const body = ctx.body as Partial<Record<keyof ResourceLimits, unknown>> | undefined;
    let next: ResourceLimits | undefined;
    try {
      next = resolveLimitsPatch(target.resourceLimits, body);
    } catch (err) {
      const err2: ApiError = {
        error: 'bad_request',
        message: err instanceof Error ? err.message : String(err),
      };
      ctx.res.json(err2, 400);
      return;
    }

    // Persist — undefined resourceLimits means "use platform default" again.
    const updated = await patchUser(id, { resourceLimits: next });
    void appendEvent({
      actorUserId: admin.id,
      actorUsername: admin.username,
      action: 'user.update_limits',
      targetUserId: id,
      metadata: {
        username: updated.username,
        // Record the final effective limits (post-merge) for audit clarity —
        // captures both the patch and what it resolved to against the prior.
        limits: updated.resourceLimits ?? RUNTIME_RESOURCE_LIMITS,
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] user.update_limits:', err));
    ctx.res.json({ user: updated });
  });
}

/**
 * Merge a partial limits patch with the user's existing override (or platform
 * default) and return the next `resourceLimits` to persist.
 *
 * Rules:
 *   - Each field accepts `null` (= unlimited), OR a positive finite number.
 *   - Fields absent from `body` → preserve the current effective value.
 *   - Returns `undefined` when every field ends up matching the platform
 *     default — that's how a "reset to default" round-trip works (the user
 *     record just stops carrying an override).
 *
 * Validation failures throw a typed Error so the route can 400 with a useful
 * message; the caller is responsible for catching.
 */
function resolveLimitsPatch(
  current: ResourceLimits | undefined,
  body: Partial<Record<keyof ResourceLimits, unknown>> | undefined
): ResourceLimits | undefined {
  const base: ResourceLimits = current ?? RUNTIME_RESOURCE_LIMITS;
  if (!body || Object.keys(body).length === 0) return current;

  const keys = Object.keys(RUNTIME_RESOURCE_LIMITS) as (keyof ResourceLimits)[];
  const merged: ResourceLimits = { ...base };
  for (const key of keys) {
    if (!(key in body)) continue;
    const raw = (body as Record<string, unknown>)[key];
    if (raw === null) {
      // null = explicit "unlimited" sentinel
      merged[key] = null;
      continue;
    }
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
      throw new Error(
        `Invalid value for ${key}: expected a non-negative number or null (unlimited), got ${JSON.stringify(raw)}`
      );
    }
    merged[key] = raw;
  }

  // If the merged result matches the platform default, drop the override —
  // saves storage and makes "reset to default" detectable in the UI (the
  // limits editor shows default values when no override is set).
  const matchesDefault = keys.every((k) => merged[k] === RUNTIME_RESOURCE_LIMITS[k]);
  return matchesDefault ? undefined : merged;
}
