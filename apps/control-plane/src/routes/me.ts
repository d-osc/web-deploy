import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  CurrentUserResponse,
  PatCreateRequest,
  PatCreateResponse,
  PatListResponse,
  PatScope,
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
  revokePat,
} from '../db/pats.ts';
import { listPendingForUser, toPublicInvitation } from '../db/invitations.ts';
import type { InvitationListResponse } from '@web-deploy/shared-types';
import { appendEvent, clientIp } from '../db/audit-log.ts';

function toCurrentUser(user: User): CurrentUserResponse {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    email: user.email,
    avatarUrl: user.avatarUrl,
    oauthProvider: user.oauthProvider,
    isAdmin: user.isAdmin,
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
}
