/**
 * OAuth cookie helpers. Three cookies travel with every OAuth round-trip:
 *
 *   wdp_oauth_state      — CSRF token, single-use (existing).
 *   wdp_oauth_intent     — 'login' | 'repos', tells the callback which flow
 *                          just completed so it can branch (new).
 *   wdp_oauth_return_to  — dashboard path to land on after the round-trip
 *                          (new, default `/projects/new`). Only used by the
 *                          repos flow; login hardcodes `/projects`.
 *
 * SameSite=Lax (not Strict) because the OAuth callback is a top-level
 * cross-site navigation — Strict would strip the cookie and break the flow.
 * HttpOnly so client-side JS can't read them. Max-Age=600 (10 min) is plenty
 * for a normal OAuth round-trip.
 *
 * Note: we take a structural `{ setHeader(name, value): unknown }` rather
 * than Node's `ServerResponse` because Elit passes its own ServerResponse
 * subclass on ctx.res — structurally compatible for our one-method use, but
 * not assignable to the full Node type.
 */

const STATE_COOKIE = 'wdp_oauth_state';
const INTENT_COOKIE = 'wdp_oauth_intent';
const RETURN_TO_COOKIE = 'wdp_oauth_return_to';
const MAX_AGE_SEC = 600;

interface HeaderCapable {
  setHeader(name: string, value: string | string[] | number): unknown;
}

function buildCookie(name: string, value: string, isProd: boolean): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${MAX_AGE_SEC}`,
    'SameSite=Lax',
    'HttpOnly',
  ];
  // Secure only in prod — local dev is http:// and Secure would drop the
  // cookie on the redirect back to /api/auth/oauth/.../callback.
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}

function buildClearCookie(name: string, isProd: boolean): string {
  const parts = [
    `${name}=`,
    'Path=/',
    'Max-Age=0',
    'SameSite=Lax',
    'HttpOnly',
  ];
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}

/**
 * Read a named cookie from the Cookie header. Returns null if missing or
 * malformed. Browsers send all cookies for same-origin requests in a single
 * `name=value; name2=value2` header — we parse that minimal grammar here.
 *
 * `cookieHeader` may be an array in some Node/Elit request shapes; we coerce
 * to a single string before parsing.
 */
function readCookie(
  cookieHeader: string | string[] | undefined,
  name: string
): string | null {
  if (!cookieHeader) return null;
  const header = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader;
  if (typeof header !== 'string') return null;
  const prefix = `${name}=`;
  for (const raw of header.split(';')) {
    const trimmed = raw.trim();
    if (!trimmed.startsWith(prefix)) continue;
    const value = trimmed.slice(prefix.length);
    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }
  return null;
}

// ─── Batched write helpers ──────────────────────────────────────────────────
//
// Node's `res.setHeader('Set-Cookie', value)` REPLACES the previous value —
// calling it four times for four cookies leaves only the last one set. So
// all start/callback cookie writes go through these batch helpers, which
// pass an array to a single setHeader call.

export interface OAuthCookieSet {
  state: string;
  intent: OAuthIntent;
  /** Dashboard path; sanitized to start with `/` (open-redirect guard). */
  returnTo?: string;
  /** Short-lived JWT for the repos flow only. */
  session?: string;
}

export function setOAuthCookies(
  res: HeaderCapable,
  set: OAuthCookieSet,
  isProd: boolean
): void {
  const cookies: string[] = [
    buildCookie(STATE_COOKIE, set.state, isProd),
    buildCookie(INTENT_COOKIE, set.intent, isProd),
  ];
  if (typeof set.returnTo === 'string') {
    const safe = set.returnTo.startsWith('/') ? set.returnTo : '/projects/new';
    cookies.push(buildCookie(RETURN_TO_COOKIE, safe, isProd));
  }
  if (typeof set.session === 'string') {
    cookies.push(buildCookie(SESSION_COOKIE, set.session, isProd));
  }
  res.setHeader('Set-Cookie', cookies);
}

export function clearOAuthCookies(res: HeaderCapable, isProd: boolean): void {
  res.setHeader('Set-Cookie', [
    buildClearCookie(STATE_COOKIE, isProd),
    buildClearCookie(INTENT_COOKIE, isProd),
    buildClearCookie(RETURN_TO_COOKIE, isProd),
    buildClearCookie(SESSION_COOKIE, isProd),
  ]);
}

// ─── State cookie ───────────────────────────────────────────────────────────
//
// Single-cookie writers are kept around for tests / one-off writes where
// batching isn't needed (e.g. setting just state without intent). All
// multi-cookie paths in the OAuth flow use the batched helpers above.

export function setStateCookie(
  res: HeaderCapable,
  value: string,
  isProd: boolean
): void {
  res.setHeader('Set-Cookie', buildCookie(STATE_COOKIE, value, isProd));
}

export function getStateFromCookie(
  cookieHeader: string | string[] | undefined
): string | null {
  return readCookie(cookieHeader, STATE_COOKIE);
}

export function clearStateCookie(res: HeaderCapable, isProd: boolean): void {
  res.setHeader('Set-Cookie', buildClearCookie(STATE_COOKIE, isProd));
}

// ─── Intent cookie ──────────────────────────────────────────────────────────

export type OAuthIntent = 'login' | 'repos';

export function setIntentCookie(
  res: HeaderCapable,
  intent: OAuthIntent,
  isProd: boolean
): void {
  res.setHeader('Set-Cookie', buildCookie(INTENT_COOKIE, intent, isProd));
}

export function getIntentFromCookie(
  cookieHeader: string | string[] | undefined
): OAuthIntent | null {
  const value = readCookie(cookieHeader, INTENT_COOKIE);
  return value === 'login' || value === 'repos' ? value : null;
}

export function clearIntentCookie(res: HeaderCapable, isProd: boolean): void {
  res.setHeader('Set-Cookie', buildClearCookie(INTENT_COOKIE, isProd));
}

// ─── Return-to cookie ───────────────────────────────────────────────────────

/**
 * Set the dashboard path to land on after the OAuth round-trip. We only
 * accept paths starting with `/` — anything else (e.g. `https://evil.com`)
 * is silently replaced with the default. This is the open-redirect guard.
 */
export function setReturnToCookie(
  res: HeaderCapable,
  path: string,
  isProd: boolean
): void {
  const safe = typeof path === 'string' && path.startsWith('/') ? path : '/projects/new';
  res.setHeader('Set-Cookie', buildCookie(RETURN_TO_COOKIE, safe, isProd));
}

export function getReturnToFromCookie(
  cookieHeader: string | string[] | undefined
): string {
  const value = readCookie(cookieHeader, RETURN_TO_COOKIE);
  return value && value.startsWith('/') ? value : '/projects/new';
}

export function clearReturnToCookie(res: HeaderCapable, isProd: boolean): void {
  res.setHeader('Set-Cookie', buildClearCookie(RETURN_TO_COOKIE, isProd));
}

// ─── Session cookie ─────────────────────────────────────────────────────────
//
// The "Import from GitHub" OAuth round-trip starts with an authenticated POST
// (the dashboard sends its JWT via Authorization header — fine for fetch, but
// NOT for the subsequent top-level navigation to github.com). We mint a fresh
// 10-minute JWT bound to the current user and stash it in this cookie so the
// OAuth callback — which fires as a top-level navigation from GitHub, with
// NO Authorization header — can still identify the user to attach the token
// to. The cookie is single-use: the callback clears it regardless of outcome.
//
// Why a fresh short-lived JWT instead of the user's real session JWT? The
// real JWT may live for days; if the user abandons the OAuth round-trip we
// don't want a stale credential lingering in a cookie. 10 minutes matches
// the rest of the OAuth cookie family.

const SESSION_COOKIE = 'wdp_oauth_session';

export function setSessionCookie(
  res: HeaderCapable,
  jwt: string,
  isProd: boolean
): void {
  res.setHeader('Set-Cookie', buildCookie(SESSION_COOKIE, jwt, isProd));
}

export function getSessionFromCookie(
  cookieHeader: string | string[] | undefined
): string | null {
  return readCookie(cookieHeader, SESSION_COOKIE);
}

export function clearSessionCookie(res: HeaderCapable, isProd: boolean): void {
  res.setHeader('Set-Cookie', buildClearCookie(SESSION_COOKIE, isProd));
}
