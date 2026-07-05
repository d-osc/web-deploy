import type { OAuthProviderAdapter, OAuthProfile } from './types.ts';

/**
 * GitLab OAuth adapter. Mirrors the structure of github.ts but targets
 * gitlab.com. Uses the web application flow:
 *   1. Redirect to gitlab.com/oauth/authorize
 *   2. GitLab redirects back with ?code
 *   3. Server exchanges code for access token at /oauth/token
 *   4. (Optional) Server fetches profile from /api/v4/user
 *
 * In v1 only the repos-import flow is wired up — there is no
 * login-with-GitLab. The `startAuthUrl` and `fetchProfile` methods are
 * implemented for completeness (the OAuthProviderAdapter interface requires
 * them) but the login routes don't include a gitlab entry, so they're never
 * reached in practice.
 *
 * Scopes for the repos flow: `read_user read_api`. Read-only is enough — we
 * list projects and read their default branch + visibility. Build-time
 * cloning of private repos goes through the separate per-project VCS-token
 * system (db/vcs-tokens.ts), not this user-level OAuth token.
 *
 * Self-hosted GitLab is NOT supported in v1 — endpoints are hardcoded to
 * gitlab.com. Adding `GITLAB_BASE_URL` env var later would be straightforward.
 */
export const gitlabAdapter: OAuthProviderAdapter = {
  startAuthUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'read_user',
      response_type: 'code',
    });
    return `https://gitlab.com/oauth/authorize?${params.toString()}`;
  },

  /**
   * Elevated-scope variant for the "Import from GitLab" picker. Adds
   * `read_api` so we can list the user's projects. The widened scope only
   * applies to this round-trip — GitLab will show a fresh consent screen
   * for the new scope.
   */
  reposAuthUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'read_user read_api',
      response_type: 'code',
    });
    return `https://gitlab.com/oauth/authorize?${params.toString()}`;
  },

  async exchangeCode({ clientId, clientSecret, redirectUri, code }) {
    // GitLab's token endpoint expects form-encoded body (unlike GitHub,
    // which accepts JSON). Returns JSON with access_token + token_type.
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });
    const res = await fetch('https://gitlab.com/oauth/token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`gitlab token exchange failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!data.access_token) {
      throw new Error(
        `gitlab token exchange error: ${data.error ?? 'unknown'} (${
          data.error_description ?? ''
        })`
      );
    }
    return data.access_token;
  },

  async fetchProfile(accessToken): Promise<OAuthProfile> {
    const res = await fetch('https://gitlab.com/api/v4/user', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`gitlab profile fetch failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      id?: number;
      username?: string;
      name?: string | null;
      email?: string | null;
      avatar_url?: string;
    };
    if (typeof data.id !== 'number' || typeof data.username !== 'string') {
      throw new Error('gitlab profile missing id/username');
    }
    return {
      subject: String(data.id),
      username: data.username,
      displayName: data.name ?? undefined,
      email: data.email ?? undefined,
      avatarUrl: data.avatar_url,
    };
  },

  /**
   * Revoke an OAuth token. GitLab's revocation endpoint takes the token +
   * client credentials in the request body (no HTTP Basic auth header like
   * GitHub uses). Treats common "already revoked / not found" responses as
   * success so the caller can unconditionally clear local state — same
   * pattern as github.ts.
   */
  async revokeToken({ clientId, clientSecret, accessToken }) {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      token: accessToken,
    });
    const res = await fetch('https://gitlab.com/oauth/revoke', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    // 200 = revoked now. GitLab returns 200 even for already-invalid tokens
    // (the end state is what matters). Any other non-OK status bubbles up
    // so the caller can log it without blocking local cleanup.
    if (res.ok) return;
    // Don't throw on common "already revoked" patterns — surface the rest.
    if (res.status === 404 || res.status === 400) return;
    throw new Error(`gitlab token revoke failed: HTTP ${res.status}`);
  },
};
