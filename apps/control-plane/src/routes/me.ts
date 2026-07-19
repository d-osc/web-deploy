import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  CurrentUserResponse,
  MyUsageResponse,
  PatCreateRequest,
  PatCreateResponse,
  PatListResponse,
  PatRegenerateResponse,
  PatScope,
  PatUpdateRequest,
  PatUpdateResponse,
  User,
} from '@web-deploy/shared-types';
import { config } from '../config.ts';
import { requireAuth, requirePatScope } from '../auth/authorize.ts';
import type { AuthedRequest } from '../auth/auth-context.ts';
import { normalizeScopes } from '../db/pats.ts';
import {
  createPat,
  getPat,
  listPatsByUser,
  regeneratePat,
  revokePat,
  updatePat,
} from '../db/pats.ts';
import { listPendingForUser, toPublicInvitation } from '../db/invitations.ts';
import type { InvitationListResponse } from '@web-deploy/shared-types';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import {
  computeCpuUsage,
  computeDiskUsageGi,
  computeMemoryUsage,
  countRunningDeploys,
  getEffectiveLimits,
  readNetworkUsage,
} from '../quotas/usage.ts';

function toCurrentUser(user: User): CurrentUserResponse {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    oauthProvider: user.oauthProvider,
    isAdmin: user.isAdmin,
    twoFactorEnabled: Boolean(user.twoFactorSecret && user.twoFactorEnabledAt),
  };
}

/**
 * Register /api/me + token + invitation + logout routes for the
 * authenticated user. All routes require a valid OAuth-issued JWT or PAT.
 */
export function registerMeRoutes(api: ServerRouter): void {
  // GET /api/me — minimal info about the authenticated user, used by the
  // dashboard header and the CLI's `whoami`.
  api.get('/api/me', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    ctx.res.json(toCurrentUser(user));
  });

  // GET /api/me/tokens — list the user's PATs (display-only, no raw values).
  api.get('/api/me/tokens', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    const tokens = await listPatsByUser(user.id);
    const response: PatListResponse = { tokens };
    ctx.res.json(response);
  });

  // POST /api/me/tokens — mint a new PAT. Returns the raw token ONCE; the
  // dashboard / CLI must persist it immediately because it's never stored
  // server-side.
  //
  // JWT-only: a leaked PAT must not be able to mint more PATs (or widen its
  // own reach by creating high-scope siblings). The dashboard uses JWT for
  // the interactive session so creation works there; the CLI's `tokens`
  // command only does list/revoke for the same reason.
  api.post('/api/me/tokens', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if ((ctx.req as AuthedRequest).pat) {
      const err: ApiError = {
        error: 'forbidden',
        message:
          'PATs cannot create other PATs — sign in via the dashboard (JWT) to mint tokens',
      };
      ctx.res.json(err, 403);
      return;
    }
    const body = ctx.body as PatCreateRequest | undefined;
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      const err: ApiError = {
        error: 'bad_request',
        message: 'name is required',
      };
      ctx.res.json(err, 400);
      return;
    }
    const expiresAt =
      typeof body?.expiresAt === 'string' ? body.expiresAt : undefined;
    const scopes: PatScope[] = normalizeScopes(body?.scopes);
    const { stored, rawToken } = await createPat({
      userId: user.id,
      name,
      expiresAt,
      scopes,
    });
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'pat.create',
      targetResourceId: stored.id,
      metadata: {
        name: stored.name,
        prefix: stored.prefix,
        scopes: stored.scopes,
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] pat.create:', err));
    const response: PatCreateResponse = { token: stored, tokenValue: rawToken };
    ctx.res.json(response);
  });

  // DELETE /api/me/tokens/:id — revoke a PAT by id. Only tokens owned by the
  // caller can be revoked (db layer enforces userId match).
  api.delete('/api/me/tokens/:id', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    const id = String(ctx.params.id ?? '');
    // Snapshot the PAT before revoke so we can record its display metadata
    // (name, prefix) in the audit event. revokePat returns only a boolean.
    const snapshot = await getPat(id);
    const revoked = await revokePat(id, user.id);
    if (!revoked) {
      const err: ApiError = {
        error: 'not_found',
        message: 'token not found or not owned by current user',
      };
      ctx.res.json(err, 404);
      return;
    }
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'pat.revoke',
      targetResourceId: id,
      metadata: snapshot
        ? { name: snapshot.name, prefix: snapshot.prefix }
        : { id },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] pat.revoke:', err));
    ctx.res.json({ revoked: true });
  });

  // PATCH /api/me/tokens/:id — edit a PAT's metadata (name and/or scopes).
  // Raw token value is NOT touched — callers wanting rotation hit
  // POST /api/me/tokens/:id/regenerate instead.
  //
  // JWT-only (same gate as POST /tokens): a PAT must not be able to widen
  // its own scopes by PATCHing itself or a sibling. This is the same
  // privilege boundary that gates PAT creation.
  //
  // Body validation: name must be a non-empty string if present; scopes is
  // re-normalized (unknown dropped, `read` ensured). 404 if the PAT id
  // doesn't exist or isn't owned by the caller — same shape as DELETE so
  // the dashboard's error handling can be shared.
  api.patch('/api/me/tokens/:id', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if ((ctx.req as AuthedRequest).pat) {
      const err: ApiError = {
        error: 'forbidden',
        message:
          'PATs cannot edit PATs — sign in via the dashboard (JWT) to manage tokens',
      };
      ctx.res.json(err, 403);
      return;
    }
    const id = String(ctx.params.id ?? '');
    const body = ctx.body as PatUpdateRequest | undefined;
    const patch: { name?: string; scopes?: PatScope[] } = {};
    if (body?.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) {
        const err: ApiError = {
          error: 'bad_request',
          message: 'name must be a non-empty string',
        };
        ctx.res.json(err, 400);
        return;
      }
      patch.name = body.name;
    }
    if (body?.scopes !== undefined) {
      patch.scopes = normalizeScopes(body.scopes);
    }
    if (patch.name === undefined && patch.scopes === undefined) {
      const err: ApiError = {
        error: 'bad_request',
        message: 'Nothing to update — send at least one of { name, scopes }.',
      };
      ctx.res.json(err, 400);
      return;
    }
    const updated = await updatePat(id, user.id, patch);
    if (!updated) {
      const err: ApiError = {
        error: 'not_found',
        message: 'token not found or not owned by current user',
      };
      ctx.res.json(err, 404);
      return;
    }
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'pat.update',
      targetResourceId: id,
      metadata: {
        name: updated.name,
        touched: {
          name: patch.name !== undefined,
          scopes: patch.scopes !== undefined,
        },
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] pat.update:', err));
    const response: PatUpdateResponse = { token: updated };
    ctx.res.json(response);
  });

  // POST /api/me/tokens/:id/regenerate — rotate the raw token value for an
  // existing PAT. The previous raw token is invalidated immediately (any
  // CLI/script using it fails auth on next request). All other fields
  // (name, scopes, expiry) are preserved.
  //
  // JWT-only (same gate as POST /tokens + PATCH): a PAT must not be able
  // to extend its own lifetime by regenerating itself after a leak — only
  // the dashboard (JWT) can trigger rotation.
  //
  // Returns PatRegenerateResponse with the new raw token shown exactly
  // once. The dashboard surfaces this via the same created-token banner
  // UI as the create flow (Copy + Delete + Dismiss).
  api.post('/api/me/tokens/:id/regenerate', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if ((ctx.req as AuthedRequest).pat) {
      const err: ApiError = {
        error: 'forbidden',
        message:
          'PATs cannot regenerate PATs — sign in via the dashboard (JWT) to rotate tokens',
      };
      ctx.res.json(err, 403);
      return;
    }
    const id = String(ctx.params.id ?? '');
    const result = await regeneratePat(id, user.id);
    if (!result) {
      const err: ApiError = {
        error: 'not_found',
        message: 'token not found or not owned by current user',
      };
      ctx.res.json(err, 404);
      return;
    }
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'pat.regenerate',
      targetResourceId: id,
      metadata: {
        name: result.stored.name,
        prefix: result.stored.prefix,
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] pat.regenerate:', err));
    const response: PatRegenerateResponse = {
      token: result.stored,
      tokenValue: result.rawToken,
    };
    ctx.res.json(response);
  });

  // GET /api/me/invitations — pending invitations addressed to the current
  // user (matched by username, case-insensitive). The dashboard surfaces
  // these on the Settings page.
  api.get('/api/me/invitations', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    const pending = await listPendingForUser(user.username);
    const response: InvitationListResponse = {
      invitations: pending.map(toPublicInvitation),
    };
    ctx.res.json(response);
  });

  // POST /api/auth/logout — semantic logout. The dashboard / CLI just
  // discards the token client-side; we return 200 unconditionally. For PAT
  // auth we additionally revoke the PAT so it can't be reused after logout.
  // (Future: when we move to opaque session tokens, this endpoint would
  // also kill the server-side session.)
  api.post('/api/auth/logout', async (ctx: ServerRouteContext) => {
    // Read user (if any) BEFORE responding so we can audit. No requireAuth —
    // logout should succeed even if the token is already invalid, so the
    // client can complete its local cleanup.
    const user = (ctx.req as { user?: User | null }).user;
    if (user) {
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'auth.logout',
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] auth.logout:', err));
    }
    ctx.res.json({ loggedOut: true });
    void config; // placeholder ref; real PAT-revoke-on-logout is a future slice
  });

  // GET /api/me/usage — effective limits + on-demand-computed usage for the
  // dashboard's /settings/usage page. Memory/CPU/disk are summed from live
  // deployment + project records; network is the persisted CF Analytics
  // counter (with lazy monthly reset applied). The response shape is a single
  // object so the UI can render four meters from one fetch.
  api.get('/api/me/usage', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    const limits = getEffectiveLimits(user);
    const [memoryMi, cpuM, diskGi, net, runningDeployments] = await Promise.all([
      computeMemoryUsage(user.id),
      computeCpuUsage(user.id),
      computeDiskUsageGi(user.id),
      readNetworkUsage(user),
      countRunningDeploys(user.id),
    ]);
    const response: MyUsageResponse = {
      limits,
      usage: {
        memoryMi,
        cpuM,
        runningDeployments,
        diskGi,
        networkBytes: net.bytes,
        networkMonthAnchor: net.monthAnchor,
        resetsAt: nextMonthAnchor(net.monthAnchor),
        networkLastRefreshedAt: user.resourceUsage?.networkLastRefreshedAt,
        actualMemoryMi: user.resourceUsage?.actualMemoryMi,
        actualCpuM: user.resourceUsage?.actualCpuM,
        actualMetricsAt: user.resourceUsage?.actualMetricsAt,
      },
    };
    ctx.res.json(response);
  });
}

/**
 * ISO timestamp for the start of the month AFTER the given anchor — the date
 * the network counter will next reset. Used in the /api/me/usage response so
 * the dashboard can render "Resets on <date>".
 */
function nextMonthAnchor(currentAnchorIso: string): string {
  const anchor = new Date(currentAnchorIso);
  return new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1).toISOString();
}
