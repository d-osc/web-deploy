import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import { timingSafeEqual } from 'node:crypto';
import type { ApiError } from '@web-deploy/shared-types';
import { config } from '../config.ts';
import { createTokenForUser } from '../auth/jwt.ts';
import { requireAuth } from '../auth/authorize.ts';
import { hasAnyAdmin, setAdmin } from '../db/users.ts';
import { listProjects, saveProjects } from '../db/projects.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

/**
 * Constant-time string compare to avoid timing oracles on the claim token.
 * Returns false on length mismatch (timingSafeEqual would throw, which we'd
 * have to swallow — so we short-circuit and only call TSE on equal lengths).
 */
function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Walk all projects and set `ownerId` on any that don't already have one.
 * This is the migration path for legacy single-admin data — when the first
 * admin claims the instance, all pre-existing projects get reassigned so
 * they're still reachable.
 *
 * Returns the number of projects reassigned (used for the success message).
 */
async function reassignLegacyProjects(ownerId: string): Promise<number> {
  const projects = await listProjects();
  let count = 0;
  const updated = projects.map((p) => {
    if (!p.ownerId) {
      count++;
      return { ...p, ownerId };
    }
    return p;
  });
  if (count > 0) await saveProjects(updated);
  return count;
}

export function registerClaimAdminRoutes(api: ServerRouter): void {
  // POST /api/auth/claim-admin
  //    Body: { "claimToken": "<token-from-server-startup-log>" }
  //
  // Auth required — must already be a regular (non-admin) user. On success,
  // promotes the caller to admin AND assigns all ownerId=null legacy
  // projects to them. Idempotent-once: refuses if any admin already exists.
  api.post('/api/auth/claim-admin', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;

    const body = ctx.body as { claimToken?: unknown } | undefined;
    const claimToken =
      typeof body?.claimToken === 'string' ? body.claimToken : '';

    if (!claimToken) {
      const err: ApiError = {
        error: 'bad_request',
        message: 'claimToken is required',
      };
      ctx.res.json(err, 400);
      return;
    }
    if (!safeStringEqual(claimToken, config.adminClaimToken)) {
      const err: ApiError = {
        error: 'forbidden',
        message: 'invalid claim token',
      };
      ctx.res.json(err, 403);
      return;
    }

    // Idempotent-once: refuse if any admin already exists. This keeps the
    // claim token from being a permanent back-door — once the first admin
    // is set, the token is effectively spent even if it's still in env.
    if (await hasAnyAdmin()) {
      const err: ApiError = {
        error: 'conflict',
        message:
          'an admin already exists on this instance; claim-admin cannot be used',
      };
      ctx.res.json(err, 409);
      return;
    }

    const promoted = await setAdmin(user.id, true);
    const reassignedCount = await reassignLegacyProjects(user.id);

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'auth.claim_admin',
      targetUserId: user.id,
      metadata: { reassignedProjects: reassignedCount },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] auth.claim_admin:', err));

    // Issue a fresh JWT — the old one still says `sub=user.id` but the
    // dashboard will replace its stored token with this new one so any
    // subsequent request hits the new admin context.
    const token = createTokenForUser(
      promoted,
      config.jwtSecret,
      config.jwtExpiresInSec
    );
    ctx.res.json({
      token,
      promoted: true,
      reassignedProjects: reassignedCount,
    });
  });
}
