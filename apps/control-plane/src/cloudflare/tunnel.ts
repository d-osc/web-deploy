// Cloudflare Tunnel Public Hostname management.
//
// Two scopes coexist in this file:
//
//   1. OPERATOR-scoped (env-configured) — the platform's own tunnel, used for
//      project-stable `<slug>.<zone>` URLs, the dashboard, harbor, etc. Reads
//      CF_API_TOKEN / CLOUDFLARE_TUNNEL_ID / CF_ACCOUNT_ID from env (set by
//      infra/k8s/setup-cloudflared-api.sh). Same as the original v1 behaviour.
//
//   2. PER-USER-scoped (parameterised) — each user connects their own CF
//      account via /api/me/cloudflare/connect and gets a dedicated tunnel.
//      Custom domains on any project they own route through their tunnel.
//      These functions take the api token / account ID / tunnel ID as
//      explicit parameters — no env reads — so multiple users' tunnels can
//      be managed from one control-plane process.
//
// Both share the same wire format against CF's configurations API; the per-
// user variants just don't cache the account ID (different callers = different
// accounts, caching would corrupt cross-user state).
//
// Required env vars for the OPERATOR scope (set by setup-cloudflared-api.sh):
//   CF_API_TOKEN (or CLOUDFLARE_TUNNEL_TOKEN) — CF API token with
//     Account:Cloudflare Tunnel:Edit
//   CLOUDFLARE_TUNNEL_ID                      — UUID of the operator tunnel
//   CF_ACCOUNT_ID                             — auto-resolved from /accounts
//     on first call if not set (see resolveOperatorAccountId)
//
// All functions are idempotent: adding a hostname that's already in the
// config is a no-op; removing one that isn't there is a no-op.

const CF_API_BASE = 'https://api.cloudflare.com/client/v4';
const CF_GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';

// ─── Operator scope: env-loaded credentials ─────────────────────────────────
const CF_API_TOKEN = process.env.CF_API_TOKEN ?? process.env.CLOUDFLARE_TUNNEL_TOKEN;
const CF_TUNNEL_ID = process.env.CLOUDFLARE_TUNNEL_ID;
const CF_ACCOUNT_ID_ENV = process.env.CF_ACCOUNT_ID;

// Account ID is constant for the process lifetime — cache after first lookup.
let cachedOperatorAccountId: string | null = null;

interface CfTunnelIngressRule {
  hostname?: string;
  service: string;
  originRequest?: Record<string, unknown>;
}

interface CfTunnelConfig {
  ingress: CfTunnelIngressRule[];
  'warp-routing'?: { enabled: boolean };
}

interface CfConfigurationsResponse {
  config: CfTunnelConfig;
  tunnel_id: string;
  version: number;
}

interface CfResponse<T = unknown> {
  result: T | null;
  success: boolean;
  errors: unknown[];
  messages: unknown[];
}

/**
 * Decrypted CF credentials for one (user account) or (platform-default)
 * source. The shape consumed by every parameterised helper in this file
 * (`cfApiCall`, `resolveAccountIdFromToken`, `ensureTunnelHostnameRule`,
 * `removeTunnelHostnameRule`). Per-user code returns this from
 * `getUserCloudflareAccountCreds`; platform-default returns it from
 * `getPlatformDefaultCreds` in platform-default.ts.
 */
export interface UserCloudflareCreds {
  apiToken: string;
  accountId: string;
  tunnelId: string;
  tunnelSecret: string;
}

/**
 * Low-level CF API call with an explicit Bearer token. Used by both the
 * operator scope (passing the env token) and per-user scope (passing the
 * user's stored token). Throws on non-2xx or `success: false` with a useful
 * prefix so callers can identify which call failed.
 */
export async function cfApiCall<T = unknown>(
  apiToken: string,
  method: string,
  path: string,
  body?: unknown
): Promise<CfResponse<T>> {
  if (!apiToken) {
    throw new Error('cfApiCall: apiToken is required (got empty string).');
  }
  const res = await fetch(`${CF_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: CfResponse<T>;
  try {
    json = text ? (JSON.parse(text) as CfResponse<T>) : { result: null, success: false, errors: [], messages: [] };
  } catch {
    throw new Error(`CF API ${method} ${path} → ${res.status}: unparseable body (first 200 chars: ${text.slice(0, 200)})`);
  }
  if (!res.ok || !json.success) {
    throw new Error(`CF API ${method} ${path} → ${res.status}: ${text}`);
  }
  return json;
}

/**
 * Low-level CF GraphQL Analytics call. Used by the per-user network meter
 * (`quotas/network-meter.ts`) to read tunnel egress for quota accounting.
 *
 * Wire format differs from the REST API:
 *   - POST only, body is `{ query, variables }`.
 *   - Success shape is `{ data, errors }` (no `result`/`success` wrapper).
 *   - `errors` is non-empty on partial/total failure even with HTTP 200 —
 *     GraphQL surfaces resolver errors here rather than as status codes.
 *
 * Throws on: non-2xx, unparseable body, transport error, or any GraphQL
 * `errors[]` entries. Callers should catch and degrade gracefully (the meter
 * is best-effort — one flaky query shouldn't block the refresh loop).
 *
 * Typed over `TData` so callers can ask for the slice of `data` they expect;
 * we don't validate the shape here, that's the caller's job.
 */
export async function cfGraphqlCall<TData = unknown>(
  apiToken: string,
  query: string,
  variables: Record<string, unknown>
): Promise<TData> {
  if (!apiToken) {
    throw new Error('cfGraphqlCall: apiToken is required (got empty string).');
  }
  const res = await fetch(CF_GRAPHQL_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });
  const text = await res.text();
  let parsed: { data?: TData; errors?: Array<{ message?: string } | string> };
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(
      `CF GraphQL → ${res.status}: unparseable body (first 200 chars: ${text.slice(0, 200)})`
    );
  }
  if (!res.ok) {
    throw new Error(`CF GraphQL → ${res.status}: ${text.slice(0, 300)}`);
  }
  if (parsed.errors && parsed.errors.length > 0) {
    const msgs = parsed.errors
      .map((e) => (typeof e === 'string' ? e : e.message ?? JSON.stringify(e)))
      .join('; ');
    throw new Error(`CF GraphQL errors: ${msgs}`);
  }
  if (!parsed.data) {
    throw new Error('CF GraphQL response had no `data` and no `errors`.');
  }
  return parsed.data;
}

/**
 * Operator-scoped API call — uses the env CF_API_TOKEN. Kept for the
 * operator-tunnel code paths (project-stable DNS, dashboard). Per-user paths
 * call `cfApiCall(userToken, ...)` directly.
 */
async function operatorCfApi<T = unknown>(method: string, path: string, body?: unknown): Promise<CfResponse<T>> {
  if (!CF_API_TOKEN) {
    throw new Error(
      'CF_API_TOKEN (or CLOUDFLARE_TUNNEL_TOKEN) env var is required for Cloudflare Tunnel management.'
    );
  }
  return cfApiCall<T>(CF_API_TOKEN, method, path, body);
}

/**
 * Resolve CF account ID from an explicit API token. Tries, in order:
 *   1. /accounts — works for tokens with Account-level Read permission.
 *   2. /zones — fallback for scoped tokens that only have Zone:Zone:Read.
 *      The /zones response includes a nested `account` object per zone, so
 *      we extract the account ID from there. Common case for tokens created
 *      by users via the dashboard's "Create Custom Token" flow, which are
 *      typically scoped to "Specific zone → <domain>" + Tunnel:Edit with no
 *      Account-level read permission.
 *
 * NOT cached — different callers (different users) would corrupt the cache.
 * The operator-scope resolver below caches because it's process-constant.
 *
 * Throws if the token has no accessible accounts or zones — caller surfaces
 * as a "Token rejected by Cloudflare" error to the user.
 */
export async function resolveAccountIdFromToken(apiToken: string): Promise<string> {
  // Try /accounts first — returns account objects directly. Scoped tokens
  // (Zone-only) typically get an empty array here even when the call itself
  // succeeds, so we fall through to /zones below rather than throwing.
  try {
    const j = await cfApiCall<Array<{ id?: string; name?: string }>>(apiToken, 'GET', '/accounts');
    const accounts = j.result ?? [];
    if (accounts.length > 0) {
      if (accounts.length > 1) {
        console.warn(
          `[cloudflare/tunnel] token sees ${accounts.length} accounts (${accounts.map((a) => a.name).join(', ')}); using first (${accounts[0]?.name}). Set CF_ACCOUNT_ID to disambiguate.`
        );
      }
      const id = accounts[0]?.id;
      if (id) return id;
    }
    // Empty result — fall through to /zones fallback.
  } catch (err) {
    console.warn(
      '[cloudflare/tunnel] /accounts lookup failed, falling back to /zones:',
      (err as Error).message
    );
  }

  // Fallback: /zones response carries a nested account.id per zone. This is
  // the path most user-created scoped tokens take.
  const zj = await cfApiCall<
    Array<{ id?: string; name?: string; account?: { id?: string; name?: string } }>
  >(apiToken, 'GET', '/zones');
  const zones = zj.result ?? [];
  if (zones.length === 0) {
    throw new Error('CF token has no accessible accounts or zones.');
  }
  if (zones.length > 1) {
    console.warn(
      `[cloudflare/tunnel] token sees ${zones.length} zones; using account from first (${zones[0]?.name}).`
    );
  }
  const accountId = zones[0]?.account?.id;
  if (!accountId) {
    throw new Error('CF /zones response had no nested account.id — token may be mis-scoped.');
  }
  return accountId;
}

/**
 * Resolve the operator account ID. Wraps `resolveAccountIdFromToken` with:
 *   1. CF_ACCOUNT_ID env var fast-path (explicit operator override).
 *   2. Process-lifetime cache (the operator account is constant).
 *
 * Operator-only — per-user callers use `resolveAccountIdFromToken` directly.
 */
async function resolveOperatorAccountId(): Promise<string> {
  if (cachedOperatorAccountId) return cachedOperatorAccountId;
  if (CF_ACCOUNT_ID_ENV) {
    cachedOperatorAccountId = CF_ACCOUNT_ID_ENV;
    return CF_ACCOUNT_ID_ENV;
  }
  if (!CF_API_TOKEN) {
    throw new Error('CF_API_TOKEN env var required to resolve operator account ID.');
  }
  const id = await resolveAccountIdFromToken(CF_API_TOKEN);
  cachedOperatorAccountId = id;
  return id;
}

/**
 * Whether the OPERATOR Tunnel is configured. Routes check this to decide
 * whether to call operator-tunnel lifecycle hooks at all — if CF env vars
 * aren't set (e.g. dev environment without CF Tunnel), project-stable DNS
 * just skips CF and falls back to in-cluster DNS only.
 *
 * Per-user tunnels have no equivalent global flag — they're "configured" iff
 * the user has at least one `cloudflareAccounts[]` entry (read via
 * `listUserCloudflareAccounts`).
 */
export function isCloudflareTunnelConfigured(): boolean {
  return Boolean(CF_API_TOKEN && CF_TUNNEL_ID);
}

/**
 * The CNAME target users must point their custom domain at — when using the
 * OPERATOR tunnel. Currently used only for back-compat / infra sanity checks;
 * custom domains now route per-user (see `userTunnelCnameTarget`).
 *
 * Renamed from `tunnelCnameTarget` in M7.5 to make scope explicit.
 */
export function operatorTunnelCnameTarget(): string | null {
  if (!CF_TUNNEL_ID) return null;
  return `${CF_TUNNEL_ID}.cfargotunnel.com`;
}

/**
 * Per-user CNAME target — `<tunnelId>.cfargotunnel.com`. Each user account
 * has its own tunnel ID; the dashboard reads this from
 * `cloudflare.selected.cnameTarget` on the project detail response (or
 * `CloudflareAccountSummary.cnameTarget` from `/api/me/cloudflare/accounts`
 * for self-view).
 */
export function userTunnelCnameTarget(tunnelId: string): string {
  return `${tunnelId}.cfargotunnel.com`;
}

/**
 * Back-compat alias for `operatorTunnelCnameTarget`. config.ts used to call
 * `tunnelCnameTarget()` — it's now removed from the response (per-user), but
 * other call sites (e.g. setup scripts) may still reference the old name.
 * Marked deprecated to nudge migration.
 *
 * @deprecated Use `operatorTunnelCnameTarget` (explicit scope) or
 *             `userTunnelCnameTarget(tunnelId)` (per-user).
 */
export const tunnelCnameTarget = operatorTunnelCnameTarget;

/**
 * List the current Public Hostname ingress rules on a tunnel. Used by the
 * custom-domain diagnose flow to answer "did our rule actually land on the
 * tunnel?" when a request hits CF Error 1033 (tunnel has no route).
 *
 * Returns just the public-relevant fields (hostname, service). Internal
 * originRequest config is stripped — the dashboard doesn't need it.
 *
 * Parameterised over (apiToken, accountId, tunnelId) so it works for both
 * the operator tunnel and per-user tunnels.
 */
export async function listTunnelIngressRules(
  apiToken: string,
  accountId: string,
  tunnelId: string
): Promise<Array<{ hostname?: string; service: string }>> {
  const existing = await cfApiCall<CfConfigurationsResponse>(
    apiToken,
    'GET',
    `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`
  );
  const config = existing.result?.config;
  if (!config) return [];
  return (config.ingress ?? []).map((r) => ({
    hostname: r.hostname,
    service: r.service,
  }));
}

/**
 * Whether a hostname is already routed by one of the given ingress rules —
 * either by an exact-match rule (`hostname === rule.hostname`) or by a
 * wildcard rule (`*.<parent-domain>` covering a single label under it).
 *
 * Used by the custom-domain verify/reprobe/diagnose flow to skip redundant
 * `ensureTunnelHostnameRule` calls when the user already added a wildcard
 * ingress at Settings → Cloudflare (e.g. `*.d-osc.com` from the platform
 * default, or `*.myapp.com` from a personal account). The wildcard routes
 * the hostname; adding a per-host rule on top is wasted config.
 *
 * Single-level match: `*.example.com` covers `foo.example.com` but NOT
 * `foo.bar.example.com` — matches DNS wildcard semantics. CF Tunnel's
 * public-hostname wildcards behave the same way.
 *
 * Pure so callers can unit-test routing decisions without hitting CF.
 */
export function hostnameCoveredByRules(
  hostname: string,
  rules: Array<{ hostname?: string; service: string }>
): { covered: boolean; byRule?: string } {
  const h = hostname.toLowerCase();
  for (const rule of rules) {
    if (!rule.hostname) continue;
    const rh = rule.hostname.toLowerCase();
    if (rh === h) return { covered: true, byRule: rh };
    if (rh.startsWith('*.')) {
      // suffix includes the leading dot: ".example.com"
      const suffix = rh.slice(1);
      if (h.endsWith(suffix) && h.length > suffix.length) {
        // prefix is the part before the suffix — must not contain a dot
        // (single-label subdomain only, matching DNS wildcard semantics).
        const prefix = h.slice(0, h.length - suffix.length);
        if (!prefix.includes('.')) {
          return { covered: true, byRule: rh };
        }
      }
    }
  }
  return { covered: false };
}

/**
 * Idempotent: ensure a Public Hostname ingress rule exists for `hostname`
 * on the given tunnel, pointing at ingress-nginx. Preserves all existing
 * rules + the catch-all 404 (must always be last).
 *
 * Parameterised over (apiToken, accountId, tunnelId) so the same function
 * works for both operator and per-user tunnels.
 */
export async function ensureTunnelHostnameRule(
  apiToken: string,
  accountId: string,
  tunnelId: string,
  hostname: string
): Promise<void> {
  const existing = await cfApiCall<CfConfigurationsResponse>(
    apiToken,
    'GET',
    `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`
  );
  const config = existing.result?.config;
  if (!config) {
    throw new Error('CF configurations response had no config object — cannot patch ingress rules.');
  }
  const ingress = config.ingress ?? [];
  // Already present? Nothing to do — idempotent.
  if (ingress.some((r) => r.hostname === hostname)) return;

  // Insert before the catch-all (last entry, identifiable by lack of hostname
  // OR service starting with http_status). If there's no catch-all (operator
  // removed it manually — shouldn't happen but defend), append at end.
  const newRule: CfTunnelIngressRule = {
    hostname,
    service: 'http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80',
  };
  const catchAllIdx = ingress.findIndex((r) => !r.hostname || r.service.startsWith('http_status:'));
  const newIngress =
    catchAllIdx >= 0
      ? [...ingress.slice(0, catchAllIdx), newRule, ...ingress.slice(catchAllIdx)]
      : [...ingress, newRule];

  await cfApiCall(
    apiToken,
    'PUT',
    `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`,
    { config: { ...config, ingress: newIngress } }
  );
  console.log(`[cloudflare/tunnel] added Public Hostname rule for ${hostname} on tunnel ${tunnelId.slice(0, 8)}`);
}

/**
 * Idempotent: remove the Public Hostname ingress rule for `hostname` if it
 * exists on the given tunnel. Safe to call when the rule is already gone.
 */
export async function removeTunnelHostnameRule(
  apiToken: string,
  accountId: string,
  tunnelId: string,
  hostname: string
): Promise<void> {
  const existing = await cfApiCall<CfConfigurationsResponse>(
    apiToken,
    'GET',
    `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`
  );
  const config = existing.result?.config;
  if (!config) {
    throw new Error('CF configurations response had no config object — cannot patch ingress rules.');
  }
  const ingress = config.ingress ?? [];
  // Not present? Nothing to do — idempotent.
  if (!ingress.some((r) => r.hostname === hostname)) return;

  const newIngress = ingress.filter((r) => r.hostname !== hostname);
  await cfApiCall(
    apiToken,
    'PUT',
    `/accounts/${accountId}/cfd_tunnel/${tunnelId}/configurations`,
    { config: { ...config, ingress: newIngress } }
  );
  console.log(`[cloudflare/tunnel] removed Public Hostname rule for ${hostname} on tunnel ${tunnelId.slice(0, 8)}`);
}

// ─── Operator-only entrypoints (kept for project-stable DNS infra) ──────────
//
// These wrap the parameterised functions with the operator's env-scoped
// credentials so existing call sites (dns.ts backfill, infra scripts) keep
// working. Custom-domain code paths do NOT use these — they go through the
// per-user variants with the owner's credentials.

/**
 * Operator-scoped variant of `ensureTunnelHostnameRule`. Used by the
 * dashboard/harbor/apps-wildcard setup script (infra/k8s/setup-cloudflared-api.sh)
 * and by `apps/control-plane/src/cloudflare/dns.ts` when it needs to wire a
 * new project-stable hostname into the operator tunnel.
 *
 * No-op (logs warning) when CF env vars aren't configured — same as v1.
 */
export async function ensureOperatorTunnelHostnameRule(hostname: string): Promise<void> {
  if (!CF_TUNNEL_ID) {
    console.warn('[cloudflare/tunnel] CLOUDFLARE_TUNNEL_ID not set — skipping ensureOperatorTunnelHostnameRule');
    return;
  }
  if (!CF_API_TOKEN) {
    console.warn('[cloudflare/tunnel] CF_API_TOKEN not set — skipping ensureOperatorTunnelHostnameRule');
    return;
  }
  const accountId = await resolveOperatorAccountId();
  await ensureTunnelHostnameRule(CF_API_TOKEN, accountId, CF_TUNNEL_ID, hostname);
}

/**
 * Operator-scoped variant of `removeTunnelHostnameRule`. No-op when CF env
 * vars aren't configured.
 */
export async function removeOperatorTunnelHostnameRule(hostname: string): Promise<void> {
  if (!CF_TUNNEL_ID) {
    console.warn('[cloudflare/tunnel] CLOUDFLARE_TUNNEL_ID not set — skipping removeOperatorTunnelHostnameRule');
    return;
  }
  if (!CF_API_TOKEN) {
    console.warn('[cloudflare/tunnel] CF_API_TOKEN not set — skipping removeOperatorTunnelHostnameRule');
    return;
  }
  const accountId = await resolveOperatorAccountId();
  await removeTunnelHostnameRule(CF_API_TOKEN, accountId, CF_TUNNEL_ID, hostname);
}
