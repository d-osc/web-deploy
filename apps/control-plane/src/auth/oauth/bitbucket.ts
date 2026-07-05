import type { OAuthProviderAdapter, OAuthProfile } from './types.ts';

/**
 * Bitbucket Cloud OAuth adapter. Mirrors the structure of gitlab.ts but
 * targets bitbucket.org. Uses the web application flow:
 *   1. Redirect to bitbucket.org/site/oauth2/authorize
 *   2. Bitbucket redirects back with ?code
 *   3. Server exchanges code for access token at /site/oauth2/access_token
 *   4. (Optional) Server fetches profile from /2.0/user
 *
 * In v1 only the repos-import flow is wired up — there is no
 * login-with-Bitbucket. The `startAuthUrl` and `fetchProfile` methods are
 * implemented for completeness (the OAuthProviderAdapter interface requires
 * them) but the login routes don't include a bitbucket entry, so they're
 * never reached in practice.
 *
 * Scopes for the repos flow: `repository`. Bitbucket's `repository` scope
 * grants read access to all repos the user can see — there is no separate
 * read-only scope. (Adding `:write` would grant write; we don't.)
 *
 * Token exchange differs from GitHub/GitLab: Bitbucket requires HTTP Basic
 * auth (base64(client_id:client_secret)) in the Authorization header, not
 * credentials in the body. The body is form-encoded like GitLab.
 *
 * Endpoints are split across two hosts:
 *   - bitbucket.org/site/oauth2/* — OAuth flow
 *   - api.bitbucket.org/2.0/*      — REST API
 *
 * Self-hosted Bitbucket Server (formerly Stash) is NOT supported —
 * different API surface entirely.
 */
export const bitbucketAdapter: OAuthProviderAdapter = {
  startAuthUrl({ clientId, redirectUri, state }) {
    // startAuthUrl is used for login only. We borrow the same scopes as
    // reposAuthUrl because login isn't wired for Bitbucket — this URL is
    // never actually hit. If we ever wire login-with-Bitbucket, narrow
    // the scope here (e.g. just `account` for openid-like profile read).
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'account',
      response_type: 'code',
    });
    return `https://bitbucket.org/site/oauth2/authorize?${params.toString()}`;
  },

  /**
   * Elevated-scope variant for the "Import from Bitbucket" picker. Adds
   * `repository` so we can list the user's repos. Bitbucket shows a fresh
   * consent screen for any scope grant.
   */
  reposAuthUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'repository',
      response_type: 'code',
    });
    return `https://bitbucket.org/site/oauth2/authorize?${params.toString()}`;
  },

  async exchangeCode({ clientId, clientSecret, redirectUri, code }) {
    // Bitbucket's token endpoint requires HTTP Basic auth (not body creds).
    // Body is form-encoded; response is JSON with access_token + token_type.
    const body = new URLSearchParams({
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });
    const basic = globalThis.Buffer.from(`${clientId}:${clientSecret}`).toString(
      'base64'
    );
    const res = await fetch('https://bitbucket.org/site/oauth2/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${basic}`,
      },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`bitbucket token exchange failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!data.access_token) {
      throw new Error(
        `bitbucket token exchange error: ${data.error ?? 'unknown'} (${
          data.error_description ?? ''
        })`
      );
    }
    return data.access_token;
  },

  async fetchProfile(accessToken): Promise<OAuthProfile> {
    const res = await fetch('https://api.bitbucket.org/2.0/user', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`bitbucket profile fetch failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      uuid?: string;
      username?: string;
      display_name?: string;
      // Bitbucket nests links under `links.<rel>.href`.
      links?: { avatar?: { href?: string } };
    };
    if (typeof data.uuid !== 'string' || typeof data.username !== 'string') {
      throw new Error('bitbucket profile missing uuid/username');
    }
    return {
      subject: data.uuid,
      username: data.username,
      displayName: data.display_name ?? undefined,
      avatarUrl: data.links?.avatar?.href,
    };
  },

  /**
   * Revoke an OAuth token. Bitbucket's revocation endpoint takes
   * `token`, `client_id`, and `client_secret` in the request body (form-
   * encoded) — same shape as GitLab's revoke endpoint, no Basic auth here.
   * Returns 204 on success. Treat common "already revoked / not found"
   * responses as success so the caller can unconditionally clear local
   * state — same pattern as github.ts/gitlab.ts.
   */
  async revokeToken({ clientId, clientSecret, accessToken }) {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      token: accessToken,
    });
    const res = await fetch('https://bitbucket.org/site/oauth2/revoke_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    // 200/204 = revoked. Bitbucket returns 200 even for already-invalid tokens.
    if (res.ok) return;
    // Don't throw on common "already revoked" patterns — surface the rest.
    if (res.status === 404 || res.status === 400) return;
    throw new Error(`bitbucket token revoke failed: HTTP ${res.status}`);
  },
};
