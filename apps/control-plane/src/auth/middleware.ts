import type { IncomingMessage, ServerResponse } from 'node:http';
import type { PersonalAccessToken, User } from '@web-deploy/shared-types';
import { resolveAuth } from './auth-context.ts';

/**
 * Resolve the bearer token (JWT or PAT) to a user (and optional PAT) on every
 * HTTP request, then stash both on the request. The per-route
 * `authorize(req,res,sec)` shim and `requireAuth(ctx)` helper both read from
 * `req.user`; the new `requirePatScope(ctx, ...)` helper reads `req.pat` to
 * decide whether the request is interactive (JWT → bypass) or scope-bound
 * (PAT → enforce).
 *
 * Express-style signature (req, res, next) — Elit 3.7.0's toMiddleware
 * routes 3-arg functions through ctx.req/ctx.res with explicit next control.
 * The `(ctx, next)` Middleware type from elit/server compiles but is NOT
 * invoked that way at runtime; cors.ts and logger.ts use the same pattern.
 *
 * Failures don't block the request — public routes can run unauthenticated,
 * and protected routes call authorize()/requireAuth() which sends 401
 * themselves on missing user.
 */
export function authMiddleware(jwtSecret: string) {
  return async (
    req: IncomingMessage,
    _res: ServerResponse,
    next: () => void
  ): Promise<void> => {
    try {
      const resolved = await resolveAuth(req, jwtSecret);
      // Mutate the request so the legacy authorize(req,res,secret) shim and
      // the new requireAuth(ctx) / requirePatScope(ctx, ...) helpers all read
      // from the same slots. JWT auth leaves `pat` null (scope bypass); PAT
      // auth populates both so scope checks can fire.
      (req as { user?: User | null }).user = resolved ? resolved.user : null;
      (req as { pat?: PersonalAccessToken | null }).pat = resolved
        ? resolved.pat
        : null;
    } catch (err) {
      console.error('[auth-middleware] resolveAuth failed:', err);
      // Swallow — let the route handler 401 via authorize()/requireAuth().
    }
    next();
  };
}
