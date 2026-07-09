import type { ElitRequest } from '@elitjs/server';
import type { PersonalAccessToken, User } from '@web-deploy/shared-types';
import { verifyToken } from './jwt.ts';
import { getPatByRawToken, looksLikePat } from '../db/pats.ts';
import { getUser } from '../db/users.ts';

/**
 * Request shape after `authMiddleware` has resolved the bearer token. We use
 * an intersection with Elit's `ElitRequest` rather than extending Node's
 * `IncomingMessage` because Elit passes its own request class on ctx.req
 * (structurally distinct from Node's). This keeps `(ctx.req as AuthedRequest)`
 * sound at all authorize()/requireAuth() call sites.
 *
 * `user` is populated for any valid token (JWT or PAT). `pat` is populated
 * *only* when the caller presented a PAT — null on JWT auth. authorize.ts
 * uses the pat slot to gate scope-bound operations (PATs are scope-capped,
 * JWTs are not).
 *
 * Both ctx.req.user and ctx.user (Elit's ServerRouteContext has a `user?: any`
 * slot) point at the same value after middleware runs — we set both so
 * `requireAuth(ctx)` and any legacy `authorize(req, res, secret)` shim read
 * from the same source.
 */
export type AuthedRequest = ElitRequest & {
  user?: User | null;
  pat?: PersonalAccessToken | null;
};

function extractToken(req: Pick<ElitRequest, 'headers'>): string | null {
  // 1) Authorization: Bearer <token>
  const raw = req.headers.authorization;
  const authHeader = Array.isArray(raw) ? raw[0] : raw;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length);
  }
  // 2) Query string ?token=... — used by the WebSocket logs-stream client
  //    (browsers can't set Authorization headers on WebSocket opening
  //    handshakes). The middleware skips this for HTTP because the URL
  //    parsing lives on ctx.query instead of req.headers; the WS handler
  //    calls resolveAuthFromToken directly.
  return null;
}

/**
 * Result of resolving a raw token. `user` is always set on success; `pat`
 * is set only when the caller presented a PAT (so the auth layer can tell
 * PAT vs JWT auth apart for scope enforcement). JWT auth returns
 * `{ user, pat: null }`.
 */
export interface ResolvedAuth {
  user: User;
  pat: PersonalAccessToken | null;
}

/**
 * Resolve a raw token (from any source) to a user + optional PAT. Tries PAT
 * branch first (cheap prefix check), then JWT. Used by both the HTTP
 * middleware and the WS logs-stream handler so they share identical
 * semantics. Returns null for any unparseable / unknown-subject /
 * inactive-user token.
 */
export async function resolveAuthFromToken(
  token: string,
  jwtSecret: string
): Promise<ResolvedAuth | null> {
  if (!token) return null;
  if (looksLikePat(token)) {
    const result = await getPatByRawToken(token);
    if (!result) return null;
    const user = await getUser(result.userId);
    if (!user || !user.active) return null;
    return { user, pat: result.pat };
  }
  const payload = verifyToken(token, jwtSecret);
  if (!payload) return null;
  const user = await getUser(payload.sub);
  if (!user || !user.active) return null;
  return { user, pat: null };
}

/**
 * HTTP middleware helper — reads token from Authorization header, resolves
 * to user + optional PAT. Returns null on missing/invalid token without
 * raising — the per-route requireAuth() handles the 401.
 *
 * Callers that need both pieces (e.g. the middleware) should use
 * `resolveAuth` and read both slots; the legacy `resolveAuthFromToken`
 * return shape now matches it so WS and HTTP paths can share code.
 */
export async function resolveAuth(
  req: Pick<ElitRequest, 'headers'>,
  jwtSecret: string
): Promise<ResolvedAuth | null> {
  const token = extractToken(req);
  if (!token) return null;
  return resolveAuthFromToken(token, jwtSecret);
}
