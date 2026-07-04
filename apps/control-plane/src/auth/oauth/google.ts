import type { OAuthProviderAdapter, OAuthProfile } from './types.ts';

/**
 * Google OAuth adapter. Uses the OIDC Authorization Code flow:
 *   1. Redirect to accounts.google.com/o/oauth2/v2/auth with scope
 *      `openid email profile` and response_type=code
 *   2. Google redirects back with ?code
 *   3. Server exchanges code at oauth2.googleapis.com/token
 *   4. Server fetches profile from openidconnect.googleapis.com/v1/userinfo
 *
 * Google UserInfo frequently omits a usable `username` field — we derive it
 * from the email local-part when available, falling back to
 * `google:<sub>` so the user is still reachable for invitations.
 */
export const googleAdapter: OAuthProviderAdapter = {
  startAuthUrl({ clientId, redirectUri, state }) {
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      response_type: 'code',
      scope: 'openid email profile',
      // Prompts for consent on first login only, not every login.
      prompt: 'consent',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  },

  async exchangeCode({ clientId, clientSecret, redirectUri, code }) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    if (!res.ok) {
      throw new Error(`google token exchange failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!data.access_token) {
      throw new Error(
        `google token exchange error: ${data.error ?? 'unknown'} (${
          data.error_description ?? ''
        })`
      );
    }
    return data.access_token;
  },

  async fetchProfile(accessToken): Promise<OAuthProfile> {
    const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`google profile fetch failed: HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    if (typeof data.sub !== 'string') {
      throw new Error('google profile missing sub');
    }
    const username = deriveUsername(data.sub, data.email);
    return {
      subject: data.sub,
      username,
      displayName: data.name,
      // Only trust the email if Google says it's verified.
      email: data.email_verified ? data.email : undefined,
      avatarUrl: data.picture,
    };
  },
};

/**
 * Derive a username from the email local-part. If email is missing (rare but
 * possible for workspace-restricted accounts), fall back to `google:<sub>`
 * — the users DB will still let them be invited via that string.
 */
function deriveUsername(sub: string, email?: string): string {
  if (email && email.includes('@')) {
    const local = email.split('@')[0] ?? '';
    if (local) return local;
  }
  return `google:${sub}`;
}
