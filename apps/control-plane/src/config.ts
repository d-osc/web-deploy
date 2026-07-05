import { randomBytes } from 'node:crypto';
import type { OAuthProvider } from '@web-deploy/shared-types';

const DEFAULT_JWT_SECRET = 'dev-secret-not-secure-change-me';

export interface OAuthProviderConfig {
  clientId: string;
  clientSecret: string;
}

export interface AppConfig {
  jwtSecret: string;
  jwtExpiresInSec: number;
  isProd: boolean;
  /** OAuth providers with both clientId and clientSecret configured. */
  oauth: {
    github: OAuthProviderConfig | null;
    google: OAuthProviderConfig | null;
    /**
     * GitLab OAuth app credentials for the "Import from GitLab" repos flow.
     * Distinct from github/google: this does NOT enable login-with-GitLab —
     * only the per-user repo-import picker. Driven by OAUTH_GITLAB_CLIENT_ID
     * + OAUTH_GITLAB_CLIENT_SECRET env vars.
     */
    gitlab: OAuthProviderConfig | null;
    /**
     * Bitbucket OAuth app credentials for the "Import from Bitbucket" repos
     * flow. Same lifecycle as gitlab — repos-only, no login-with-Bitbucket.
     * Driven by OAUTH_BITBUCKET_CLIENT_ID + OAUTH_BITBUCKET_CLIENT_SECRET.
     */
    bitbucket: OAuthProviderConfig | null;
    /**
     * Base URL the OAuth provider redirects to after callback. Must match
     * the dashboard origin exactly. Defaults to http://localhost:4000 in
     * dev; override with `OAUTH_REDIRECT_BASE` for production.
     */
    redirectBase: string;
  };
  /** Public dashboard URL — OAuth callback lands here with `?token=...`. */
  dashboardUrl: string;
  /**
   * Control-plane URL reachable from inside the k8s cluster. Used by the
   * kaniko build job's init container to fetch uploaded zip sources.
   *
   * Default `http://host.docker.internal:4000` works out of the box on
   * Docker Desktop (Mac/Windows) where `host.docker.internal` is a built-in
   * DNS alias that resolves to the host's IP from inside containers. On
   * Linux docker, set `extraHosts: ["host.docker.internal:host-gateway"]`
   * on the k3d cluster OR override this with the k3d-specific alias
   * `host.k3d.internal` if your k3d version registers it.
   *
   * In production set `WEB_DEPLOY_INTERNAL_URL` to the in-cluster service
   * DNS, e.g. `http://web-deploy-control-plane.default.svc.cluster.local:4000`.
   */
  internalUrl: string;
  /**
   * Filesystem directory where uploaded zip sources live. Each project
   * gets one file: `<dir>/<projectId>.zip`. Overwritten on re-upload.
   * Defaults to `./data/uploads` (relative to the control-plane CWD).
   */
  uploadsDir: string;
  /** Max zip upload size in bytes (default 100 MiB). */
  maxZipBytes: number;
  /**
   * Token that grants admin role to whoever holds it. Used once during
   * initial setup (auto-generated if env unset; logged on first boot).
   * After the first claim, the server tracks that the token has been
   * spent and refuses further claims.
   */
  adminClaimToken: string;
}

function readEnv(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.length > 0 ? v : fallback;
}

/**
 * Required env var — fails fast at boot if unset. Use for values that have no
 * safe default (e.g. URLs that must point at the operator's real domain).
 */
function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || v.length === 0) {
    throw new Error(
      `${name} env var is required. Set it in .env (see .env.example).`
    );
  }
  return v;
}

function readOAuthProvider(prefix: string): OAuthProviderConfig | null {
  const clientId = process.env[`${prefix}_CLIENT_ID`];
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`];
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/**
 * Auto-generate a one-time admin-claim token. Random 24 hex chars is enough
 * entropy for an interactive setup flow where it's logged to console and
 * copy-pasted within seconds.
 */
function defaultAdminClaimToken(): string {
  return randomBytes(12).toString('hex');
}

export const config: AppConfig = {
  jwtSecret: readEnv('WEB_DEPLOY_JWT_SECRET', DEFAULT_JWT_SECRET),
  jwtExpiresInSec: 7 * 24 * 60 * 60,
  isProd: process.env.NODE_ENV === 'production',
  oauth: {
    github: readOAuthProvider('OAUTH_GITHUB'),
    google: readOAuthProvider('OAUTH_GOOGLE'),
    gitlab: readOAuthProvider('OAUTH_GITLAB'),
    bitbucket: readOAuthProvider('OAUTH_BITBUCKET'),
    redirectBase: requireEnv('OAUTH_REDIRECT_BASE'),
  },
  dashboardUrl: readEnv('WEB_DEPLOY_DASHBOARD_URL', 'http://localhost:4000'),
  internalUrl: readEnv('WEB_DEPLOY_INTERNAL_URL', 'http://host.docker.internal:4000'),
  uploadsDir: readEnv('WEB_DEPLOY_UPLOADS_DIR', './data/uploads'),
  maxZipBytes: parseInt(readEnv('WEB_DEPLOY_MAX_ZIP_BYTES', String(100 * 1024 * 1024)), 10),
  adminClaimToken: readEnv('WEB_DEPLOY_ADMIN_CLAIM_TOKEN', defaultAdminClaimToken()),
};

/**
 * Providers with complete configuration, in display order (GitHub first —
 * most relevant for a deploy platform). Surfaced via `/api/config` so the
 * dashboard login page knows which sign-in buttons to render.
 */
export function enabledOauthProviders(): OAuthProvider[] {
  const out: OAuthProvider[] = [];
  if (config.oauth.github) out.push('github');
  if (config.oauth.google) out.push('google');
  return out;
}

if (config.isProd && config.jwtSecret === DEFAULT_JWT_SECRET) {
  console.warn('[security] WEB_DEPLOY_JWT_SECRET is using default in production');
}
