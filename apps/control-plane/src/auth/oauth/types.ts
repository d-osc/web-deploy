import type { OAuthProvider } from '@web-deploy/shared-types';

/**
 * Normalized OAuth identity returned by a provider's profile endpoint.
 * Provider adapters (github.ts, google.ts) translate their raw API response
 * into this shape so the rest of the system stays provider-agnostic.
 *
 * `subject` is the stable account identifier at the provider (GitHub `id`,
 * Google `sub`). `username` is required and must be a usable identifier for
 * invitations / display — provider adapters derive it per-provider rules.
 */
export interface OAuthProfile {
  subject: string;
  username: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
}

/**
 * Provider adapter. Each provider implements this; the route handler stays
 * generic across all providers. Methods correspond to the three OAuth
 * Authorization Code Flow steps: build the redirect URL, exchange the code
 * for an access token, fetch the user profile.
 */
export interface OAuthProviderAdapter {
  /** Build the provider authorization URL the browser is redirected to. */
  startAuthUrl(params: {
    clientId: string;
    redirectUri: string;
    state: string;
  }): string;

  /**
   * Optional: build an authorization URL with elevated scopes for the
   * "Import from GitHub" picker. Only GitHub implements this; the route
   * handler skips the feature entirely when the active adapter doesn't.
   */
  reposAuthUrl?(params: {
    clientId: string;
    redirectUri: string;
    state: string;
  }): string;

  /**
   * Optional: revoke an access token at the provider so the integration
   * is fully disconnected (not just locally forgotten). Only GitHub
   * implements this for the repos flow. Best-effort — implementations
   * should resolve rather than reject on common "already revoked" errors
   * so the caller can unconditionally proceed to clear local state.
   */
  revokeToken?(params: {
    clientId: string;
    clientSecret: string;
    accessToken: string;
  }): Promise<void>;

  /** Exchange the authorization code for an access token. */
  exchangeCode(params: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    code: string;
  }): Promise<string>;

  /** Fetch the user profile using a fresh access token. */
  fetchProfile(accessToken: string): Promise<OAuthProfile>;
}

/** Registry of available adapters, keyed by provider id. */
export type OAuthProviderRegistry = Record<
  OAuthProvider,
  OAuthProviderAdapter
>;
