import type { OAuthProviderAdapter, OAuthProfile } from './types.ts';

/**
 * GitHub OAuth adapter. Uses the web application flow:
 *   1. Redirect to github.com/login/oauth/authorize
 *   2. GitHub redirects back with ?code
 *   3. Server exchanges code for access token at /login/oauth/access_token
 *   4. Server fetches profile from /user
 *
 * Scope `read:user user:email` lets us see the user's email even when it's
 * private (some accounts have no public email — we then fall back to the
 * primary email endpoint). For now we rely on the profile-only `email` field
 * and don't do the second /user/emails call; that can be added later if
 * missing emails cause friction.
 */
export const githubAdapter: OAuthProviderAdapter = {
  startAuthUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'read:user user:email',
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  },

  /**
   * Elevated-scope variant for the "Import from GitHub" picker. Adds `repo`
   * (private + public read/write) so the user can import private repos too.
   * The widened scope only applies to this round-trip — the login flow above
   * stays minimal. GitHub will show a fresh consent screen for the new scope
   * even if the user previously authorized the minimal scope.
   */
  reposAuthUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'read:user user:email repo',
    });
    return `https://github.com/login/oauth/authorize?${params.toString()}`;
  },

  async exchangeCode({ clientId, clientSecret, redirectUri, code }) {
    const res = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
    });
    if (!res.ok) {
      throw new Error(`github token exchange failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!data.access_token) {
      throw new Error(
        `github token exchange error: ${data.error ?? 'unknown'} (${
          data.error_description ?? ''
        })`
      );
    }
    return data.access_token;
  },

  async fetchProfile(accessToken): Promise<OAuthProfile> {
    const res = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        // GitHub API requires a User-Agent or it 403s.
        'User-Agent': 'web-deploy-control-plane',
      },
    });
    if (!res.ok) {
      throw new Error(`github profile fetch failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      id?: number;
      login?: string;
      name?: string | null;
      email?: string | null;
      avatar_url?: string;
    };
    if (typeof data.id !== 'number' || typeof data.login !== 'string') {
      throw new Error('github profile missing id/login');
    }
    return {
      subject: String(data.id),
      username: data.login,
      displayName: data.name ?? undefined,
      email: data.email ?? undefined,
      avatarUrl: data.avatar_url,
    };
  },

  /**
   * Revoke an OAuth app access token. Uses the application-level revocation
   * endpoint (HTTP Basic auth with client_id:client_secret) since the token
   * itself isn't a bearer for revocation — the app credentials are.
   *
   * Treats the common "already revoked / not found" responses (404, 400) as
   * success so the caller can unconditionally proceed to clear local state.
   * Network or auth failures bubble up — those indicate a real problem the
   * caller may want to surface, but they don't block local cleanup.
   */
  async revokeToken({ clientId, clientSecret, accessToken }) {
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const res = await fetch(
      `https://api.github.com/applications/${clientId}/token`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Basic ${basic}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'web-deploy-control-plane',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ access_token: accessToken }),
      }
    );
    // 204 = revoked now, 404 = never existed (already revoked). Both are
    // success for our purposes — the end state is "no valid token".
    if (res.status === 204 || res.status === 404) return;
    // GitHub sometimes returns 400 for already-invalid tokens. Same idea:
    // end state is what matters.
    if (res.status === 400) return;
    if (!res.ok) {
      throw new Error(`github token revoke failed: HTTP ${res.status}`);
    }
  },
};
