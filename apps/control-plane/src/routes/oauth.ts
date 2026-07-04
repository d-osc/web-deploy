import { type ServerRouter, type ServerRouteContext } from 'elit/server';
import { randomBytes } from 'node:crypto';
import type { ApiError, OAuthProvider } from '@web-deploy/shared-types';
import { config, enabledOauthProviders } from '../config.ts';
import { createTokenForUser, verifyToken } from '../auth/jwt.ts';
import { findOrCreateByOauth, getUser, patchUser } from '../db/users.ts';
import { requireAuth } from '../auth/authorize.ts';
import { encrypt, decrypt } from '../crypto/aes.ts';
import type { OAuthProviderAdapter, OAuthProfile } from '../auth/oauth/types.ts';
import { githubAdapter } from '../auth/oauth/github.ts';
import { googleAdapter } from '../auth/oauth/google.ts';
import {
  setOAuthCookies,
  clearOAuthCookies,
  getStateFromCookie,
  getIntentFromCookie,
  getReturnToFromCookie,
  getSessionFromCookie,
} from '../auth/oauth/cookies.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

/** Provider id → adapter. Only providers with configured credentials appear. */
function adapterFor(provider: string): {
  provider: OAuthProvider;
  adapter: OAuthProviderAdapter;
  clientId: string;
  clientSecret: string;
} | null {
  if (provider === 'github' && config.oauth.github) {
    return {
      provider: 'github',
      adapter: githubAdapter,
      clientId: config.oauth.github.clientId,
      clientSecret: config.oauth.github.clientSecret,
    };
  }
  if (provider === 'google' && config.oauth.google) {
    return {
      provider: 'google',
      adapter: googleAdapter,
      clientId: config.oauth.google.clientId,
      clientSecret: config.oauth.google.clientSecret,
    };
  }
  return null;
}

/**
 * Build the redirect_uri we hand to the provider. Always `<redirectBase>/api/auth/oauth/<provider>/callback`.
 * The provider will hit this URL after the user authorizes.
 */
function callbackRedirectUri(provider: string): string {
  return `${config.oauth.redirectBase.replace(/\/$/, '')}/api/auth/oauth/${provider}/callback`;
}

/**
 * Build the dashboard URL the callback redirects to. Uses hash routing
 * (`/#/login/callback?token=...`) because the dashboard uses hash mode —
 * putting the JWT in the hash keeps it out of server access logs.
 */
function dashboardCallbackUrl(token: string, error?: string): string {
  const base = config.dashboardUrl.replace(/\/$/, '');
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (error) params.set('error', error);
  return `${base}/#/login/callback?${params.toString()}`;
}

export function registerOauthRoutes(api: ServerRouter): void {
  // GET /api/auth/oauth/:provider/start
  //    Provider name in the URL; redirects browser to provider authorize URL.
  api.get(
    '/api/auth/oauth/:provider/start',
    async (ctx: ServerRouteContext) => {
      const provider = String(ctx.params.provider ?? '');
      const resolved = adapterFor(provider);
      if (!resolved) {
        const err: ApiError = {
          error: 'bad_request',
          message: `OAuth provider '${provider}' is not configured`,
        };
        ctx.res.json(err, 400);
        return;
      }

      // Random state token — 16 bytes hex is 32 chars, plenty of entropy for
      // CSRF defense on a 10-minute OAuth round-trip.
      const state = randomBytes(16).toString('hex');
      // Batch state + intent into a single Set-Cookie header — Elit's
      // setHeader REPLACES, so sequential writes would leave only the last.
      setOAuthCookies(ctx.res, { state, intent: 'login' }, config.isProd);

      const startUrl = resolved.adapter.startAuthUrl({
        clientId: resolved.clientId,
        redirectUri: callbackRedirectUri(provider),
        state,
      });
      // 302 → provider. Elit's ServerResponse mirrors Node's, so writeHead
      // works the same way as in the cors middleware's setHeader path.
      ctx.res.writeHead(302, { Location: startUrl });
      ctx.res.end();
    }
  );

  // POST /api/auth/github/repos/start
  //    Kicks off the elevated-scope OAuth round-trip used by the
  //    "Import from GitHub" picker on /projects/new. Requires an existing
  //    JWT-authenticated session (we need to know which User record to
  //    attach the resulting token to). Returns `{ redirectUrl }` so the
  //    dashboard can navigate there as a top-level GET — the cookies set in
  //    this response (state, intent, return_to, session) ride along to the
  //    GitHub authorize URL and back via the callback.
  //
  //    Why POST + JSON instead of GET + 302? Top-level GET navigations don't
  //    send the Authorization header, so we couldn't authenticate the start
  //    step. The dashboard already has the JWT in localStorage for fetch.
  //    Minting a short-lived session JWT here (stored as a cookie) lets the
  //    later top-level callback identify the user without any client-side
  //    cookie-setting gymnastics.
  api.post(
    '/api/auth/github/repos/start',
    async (ctx: ServerRouteContext) => {
      const user = requireAuth(ctx);
      if (!user) return;

      if (!config.oauth.github || !githubAdapter.reposAuthUrl) {
        ctx.res.json({ error: 'github_not_configured' }, 400);
        return;
      }

      const body = (ctx.body ?? {}) as { returnTo?: string };
      const returnTo =
        typeof body.returnTo === 'string' && body.returnTo.startsWith('/')
          ? body.returnTo
          : '/projects/new';

      const state = randomBytes(16).toString('hex');
      // Short-lived JWT bound to this user — survives the round-trip via
      // cookie so the callback (top-level nav, no Authorization header)
      // can still identify them.
      const sessionJwt = createTokenForUser(user, config.jwtSecret, 600);
      // Batch all four cookies into one Set-Cookie header — Elit's
      // setHeader REPLACES on each call, so four sequential writes would
      // leave only the last (session) cookie and lose the state token,
      // which would then fail the callback's CSRF check.
      setOAuthCookies(
        ctx.res,
        { state, intent: 'repos', returnTo, session: sessionJwt },
        config.isProd
      );

      const redirectUrl = githubAdapter.reposAuthUrl({
        clientId: config.oauth.github.clientId,
        redirectUri: callbackRedirectUri('github'),
        state,
      });
      ctx.res.json({ redirectUrl });
    }
  );

  // DELETE /api/auth/github/repos/disconnect
  //    Revoke the user's stored GitHub `repo`-scope access token at GitHub's
  //    application-token revocation endpoint and clear it from the User record.
  //    Best-effort remote revoke: even if GitHub's endpoint is unreachable or
  //    the token is already invalid, we still clear local state so the user
  //    can re-connect fresh from the dashboard.
  //
  //    Idempotent — calling twice is safe (the second call finds no token and
  //    returns ok without hitting GitHub). Audit-logged so disconnects are
  //    traceable in the audit log alongside connects.
  api.delete(
    '/api/auth/github/repos/disconnect',
    async (ctx: ServerRouteContext) => {
      const user = requireAuth(ctx);
      if (!user) return;

      if (!config.oauth.github || !githubAdapter.revokeToken) {
        ctx.res.json({ error: 'github_not_configured' }, 400);
        return;
      }

      const stored = user.githubRepoAccessToken;
      // No token stored — nothing to disconnect. Return ok so the dashboard
      // can call this unconditionally on "Disconnect" without checking state.
      if (!stored) {
        ctx.res.json({ ok: true, revoked: false });
        return;
      }

      // Best-effort remote revoke. Failures here don't block local cleanup —
      // the user's intent is "forget my token" and that always succeeds
      // locally. We surface unexpected provider errors in logs for diagnosis
      // but not to the user (they don't need to know GitHub hiccuped).
      try {
        const accessToken = decrypt(stored);
        await githubAdapter.revokeToken({
          clientId: config.oauth.github.clientId,
          clientSecret: config.oauth.github.clientSecret,
          accessToken,
        });
      } catch (err) {
        console.error('[oauth:github] remote revoke failed:', err);
      }

      // Clear local state. Setting to undefined via patchUser spreads the
      // value; writeAll runs JSON.stringify which strips undefined keys, so
      // the persisted record is clean.
      await patchUser(user.id, {
        githubRepoAccessToken: undefined,
        githubRepoTokenUpdatedAt: undefined,
      });

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'github.disconnect_repos',
        metadata: { provider: 'github' },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] github.disconnect_repos:', err));

      ctx.res.json({ ok: true, revoked: true });
    }
  );

  // GET /api/auth/oauth/:provider/callback
  //    Provider redirects here with ?code and ?state. Validate state against
  //    cookie, exchange code, fetch profile, issue JWT, redirect to dashboard.
  api.get(
    '/api/auth/oauth/:provider/callback',
    async (ctx: ServerRouteContext) => {
      const provider = String(ctx.params.provider ?? '');
      const resolved = adapterFor(provider);
      if (!resolved) {
        ctx.res.writeHead(302, {
          Location: dashboardCallbackUrl('', 'unknown_provider'),
        });
        ctx.res.end();
        return;
      }

      const query = ctx.query as Record<string, string>;
      const code = typeof query.code === 'string' ? query.code : '';
      const state = typeof query.state === 'string' ? query.state : '';
      const providerError =
        typeof query.error === 'string' ? query.error : '';

      // Clear all OAuth cookies regardless of outcome — they're single-use.
      // The intent and session cookies only matter for the repos flow, but
      // clearing them unconditionally is harmless and keeps the cleanup path
      // uniform across both flows. Batched into one Set-Cookie header because
      // Elit's setHeader REPLACES on each call.
      clearOAuthCookies(ctx.res, config.isProd);

      // Provider-side error (user declined consent, etc.) — pass through.
      if (providerError) {
        ctx.res.writeHead(302, {
          Location: dashboardCallbackUrl('', providerError),
        });
        ctx.res.end();
        return;
      }
      if (!code || !state) {
        ctx.res.writeHead(302, {
          Location: dashboardCallbackUrl('', 'missing_code_or_state'),
        });
        ctx.res.end();
        return;
      }

      // State must match what we set in the start handler. This is the CSRF
      // defense for the OAuth flow.
      const expectedState = getStateFromCookie(ctx.req.headers.cookie);
      if (!expectedState || expectedState !== state) {
        ctx.res.writeHead(302, {
          Location: dashboardCallbackUrl('', 'state_mismatch'),
        });
        ctx.res.end();
        return;
      }

      // Exchange code → access token. Both branches need this.
      let accessToken: string;
      try {
        accessToken = await resolved.adapter.exchangeCode({
          clientId: resolved.clientId,
          clientSecret: resolved.clientSecret,
          redirectUri: callbackRedirectUri(provider),
          code,
        });
      } catch (err) {
        console.error(`[oauth:${provider}] code exchange failed:`, err);
        ctx.res.writeHead(302, {
          Location: dashboardCallbackUrl('', 'provider_error'),
        });
        ctx.res.end();
        return;
      }

      // Branch on intent. The repos-connect flow was kicked off by an
      // authed dashboard user — the short-lived session cookie carries
      // their identity. The login flow runs the original profile→user→JWT
      // path.
      const intent = getIntentFromCookie(ctx.req.headers.cookie);
      if (intent === 'repos') {
        await handleReposCallback(ctx, resolved.provider, accessToken);
        return;
      }

      // Login flow: profile → user → JWT.
      let profile: OAuthProfile;
      try {
        profile = await resolved.adapter.fetchProfile(accessToken);
      } catch (err) {
        console.error(`[oauth:${provider}] profile fetch failed:`, err);
        ctx.res.writeHead(302, {
          Location: dashboardCallbackUrl('', 'provider_error'),
        });
        ctx.res.end();
        return;
      }

      const user = await findOrCreateByOauth(resolved.provider, profile);
      if (!user.active) {
        ctx.res.writeHead(302, {
          Location: dashboardCallbackUrl('', 'account_deactivated'),
        });
        ctx.res.end();
        return;
      }
      const token = createTokenForUser(
        user,
        config.jwtSecret,
        config.jwtExpiresInSec
      );
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'auth.login',
        metadata: { provider: resolved.provider },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] auth.login:', err));
      ctx.res.writeHead(302, { Location: dashboardCallbackUrl(token) });
      ctx.res.end();
    }
  );

  // GET /api/auth/oauth/providers — convenience for the dashboard to know
  // which providers to show. /api/config already exposes this, but having a
  // dedicated route keeps the auth namespace coherent.
  api.get('/api/auth/oauth/providers', async (ctx: ServerRouteContext) => {
    ctx.res.json({ providers: enabledOauthProviders() });
  });
}

/**
 * Handle the elevated-scope callback for the "Import from GitHub" picker.
 * The user is identified by the short-lived session JWT in the cookie set
 * during POST /api/auth/github/repos/start. We persist the encrypted
 * access token on their User record, audit-log, and redirect back to the
 * dashboard path stored in the return-to cookie (default `/projects/new`).
 *
 * On any failure (session cookie missing/invalid, user not found) we
 * redirect to the dashboard with an error flag in the hash — the dashboard's
 * New project page renders an appropriate error state from it.
 */
async function handleReposCallback(
  ctx: ServerRouteContext,
  provider: OAuthProvider,
  accessToken: string
): Promise<void> {
  const sessionJwt = getSessionFromCookie(ctx.req.headers.cookie);
  if (!sessionJwt) {
    ctx.res.writeHead(302, {
      Location: dashboardCallbackUrl('', 'repos_no_session'),
    });
    ctx.res.end();
    return;
  }
  // Reuse the main JWT verifier — the session cookie is structurally a
  // normal user JWT, just short-lived.
  const payload = verifyToken(sessionJwt, config.jwtSecret);
  if (!payload) {
    ctx.res.writeHead(302, {
      Location: dashboardCallbackUrl('', 'repos_bad_session'),
    });
    ctx.res.end();
    return;
  }
  const user = await getUser(payload.sub);
  if (!user || !user.active) {
    ctx.res.writeHead(302, {
      Location: dashboardCallbackUrl('', 'account_deactivated'),
    });
    ctx.res.end();
    return;
  }

  // Persist the encrypted token + timestamp. The token is NEVER returned
  // by any endpoint — write-only as far as the API surface goes.
  await patchUser(user.id, {
    githubRepoAccessToken: encrypt(accessToken),
    githubRepoTokenUpdatedAt: new Date().toISOString(),
  });

  void appendEvent({
    actorUserId: user.id,
    actorUsername: user.username,
    action: 'github.connect_repos',
    metadata: { provider },
    ipAddress: clientIp(ctx.req),
  }).catch((err) => console.error('[audit] github.connect_repos:', err));

  const returnTo = getReturnToFromCookie(ctx.req.headers.cookie);
  const base = config.dashboardUrl.replace(/\/$/, '');
  // Dashboard uses hash-mode routing — server only serves the SPA shell at
  // `/`, so /projects/new would 404. Insert the `#` separator so the path
  // lands inside the hash where the client router can pick it up.
  ctx.res.writeHead(302, { Location: `${base}/#${returnTo}` });
  ctx.res.end();
}
