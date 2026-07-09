// Platform-default CF account — operator-provided via .env, available as a
// shared fallback for any project that doesn't bind to a user account.
//
// Sibling to user-cf.ts. Where user-cf.ts owns the per-user multi-account
// lifecycle (CRUD on User.cloudflareAccounts[]), this module owns the
// platform-wide default sourced from the existing operator tunnel env vars
// (`CF_API_TOKEN`, `CLOUDFLARE_TUNNEL_ID`, `CLOUDFLARE_TUNNEL_SECRET`,
// `CF_ACCOUNT_ID`). No new tunnel is provisioned — the operator's
// `infra/k8s/cloudflared.yaml` (2 replicas) is reused, so this module is
// a thin reader.
//
// Custom-domain routes that resolve a project to platform-default pass
// these creds to the parameterised helpers in tunnel.ts (the same helpers
// user accounts use), so traffic for "platform-default-bound" custom
// hostnames flows through the operator tunnel alongside `<slug>.<zone>`
// project-stable URLs.

import type { PlatformCloudflareStatus } from '@web-deploy/shared-types';
import type { UserCloudflareCreds } from './tunnel.ts';

/**
 * All four env vars must be present + non-empty for the platform default to
 * be considered configured. All-or-nothing because partial config (e.g.
 * token without tunnelId) can't drive any CF API call successfully.
 */
export function isPlatformDefaultConfigured(): boolean {
  return Boolean(
    process.env.CF_API_TOKEN &&
      process.env.CLOUDFLARE_TUNNEL_ID &&
      process.env.CLOUDFLARE_TUNNEL_SECRET &&
      process.env.CF_ACCOUNT_ID
  );
}

/**
 * Public projection of the platform-default CF account. Returns null when
 * not configured so the API can serialize the field as `undefined` (cleaner
 * than `null` in the JSON response — clients treat absence + null the same).
 *
 * No secrets — same projection as CloudflareAccountSummary for user accounts.
 */
export function getPlatformDefaultStatus(): PlatformCloudflareStatus | null {
  if (!isPlatformDefaultConfigured()) return null;
  const tunnelId = process.env.CLOUDFLARE_TUNNEL_ID!;
  return {
    accountId: process.env.CF_ACCOUNT_ID!,
    tunnelId,
    cnameTarget: `${tunnelId}.cfargotunnel.com`,
  };
}

/**
 * Server-side-only accessor for the platform-default creds. Returns null
 * when not configured. Plaintext (no decryption) — matches the operator
 * posture where the setup script writes raw values to .env.
 *
 * Used by custom-domains.ts to call parameterised CF API helpers
 * (`ensureTunnelHostnameRule` / `removeTunnelHostnameRule`) on the operator
 * tunnel when a project resolves to platform-default.
 */
export function getPlatformDefaultCreds(): UserCloudflareCreds | null {
  if (!isPlatformDefaultConfigured()) return null;
  return {
    apiToken: process.env.CF_API_TOKEN!,
    accountId: process.env.CF_ACCOUNT_ID!,
    tunnelId: process.env.CLOUDFLARE_TUNNEL_ID!,
    tunnelSecret: process.env.CLOUDFLARE_TUNNEL_SECRET!,
  };
}
