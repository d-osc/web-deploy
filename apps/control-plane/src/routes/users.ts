import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type { ApiError, UserListResponse } from '@web-deploy/shared-types';
import { requireAdmin, requirePatScope } from '../auth/authorize.ts';
import {
  listUsers,
  setActive,
  setAdmin,
  getUser,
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
    const users = await listUsers();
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
}
