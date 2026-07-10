// Cloudflare DNS management for project-stable URLs.
//
// Project-stable URLs (`<slug>.<zone>`) use *explicit* DNS records per
// project — not a wildcard — so deleting a project makes its URL NXDOMAIN
// (DNS doesn't resolve) instead of just 404'ing through ingress-nginx.
//
// Per-deployment URLs (`<sha>-<slug>-<user>.<zone>`) keep using the
// wildcard `*.<zone>` rule because deployments come and go frequently;
// creating a DNS record per deploy would be wasteful and slow.
//
// Required env vars (set by infra/k8s/setup-cloudflared-api.sh):
//   CLOUDFLARE_TUNNEL_TOKEN  — CF API token (Account:Tunnel:Edit, Zone:DNS:Edit, Zone:Read)
//   CLOUDFLARE_TUNNEL_ID     — UUID of the connector tunnel
//   CLOUDFLARE_ZONE_NAME     — apex domain (e.g. d-osc.com)
//   CLOUDFLARE_ZONE_ID       — optional; auto-resolved from zone name on first call
//
// All functions are idempotent: safe to call on every create/delete + on boot backfill.

const CF_API_BASE = 'https://api.cloudflare.com/client/v4';

const CF_API_TOKEN = process.env.CF_API_TOKEN ?? process.env.CLOUDFLARE_TUNNEL_TOKEN;
const CF_TUNNEL_ID = process.env.CLOUDFLARE_TUNNEL_ID;
const CF_ZONE_NAME = process.env.CLOUDFLARE_ZONE_NAME;
const CF_ZONE_ID = process.env.CLOUDFLARE_ZONE_ID;

// Zone ID is constant for the process lifetime — cache after first lookup.
let cachedZoneId: string | null = null;

interface CfDnsRecord {
  id: string;
  type: string;
  name: string;
  content: string;
  proxied: boolean;
}

interface CfResponse<T = unknown> {
  result: T | null;
  success: boolean;
  errors: unknown[];
  messages: unknown[];
}

async function cfApi<T = unknown>(method: string, path: string, body?: unknown): Promise<CfResponse<T>> {
  if (!CF_API_TOKEN) {
    throw new Error(
      'CF_API_TOKEN (or CLOUDFLARE_TUNNEL_TOKEN) env var is required for Cloudflare DNS management.'
    );
  }
  const res = await fetch(`${CF_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${CF_API_TOKEN}`,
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
 * Resolve the platform zone's tag (ID). `CLOUDFLARE_ZONE_ID` wins if set;
 * otherwise looked up by `CLOUDFLARE_ZONE_NAME` via `/zones?name=`. Cached
 * for process lifetime — the zone doesn't move.
 *
 * Exported so `quotas/network-meter.ts` can use the same tag for CF Zone
 * Analytics (per-project egress) without duplicating the env read + lookup.
 */
export async function resolvePlatformZoneId(): Promise<string> {
  if (cachedZoneId) return cachedZoneId;
  if (CF_ZONE_ID) {
    cachedZoneId = CF_ZONE_ID;
    return CF_ZONE_ID;
  }
  if (!CF_ZONE_NAME) {
    throw new Error('CLOUDFLARE_ZONE_NAME (or CLOUDFLARE_ZONE_ID) env var is required.');
  }
  const j = await cfApi<CfDnsRecord[]>('GET', `/zones?name=${encodeURIComponent(CF_ZONE_NAME)}`);
  const id = (j.result as Array<{ id?: string }> | null)?.[0]?.id;
  if (!id) {
    throw new Error(`Zone ${CF_ZONE_NAME} not found on this Cloudflare account.`);
  }
  cachedZoneId = id;
  return id;
}

/**
 * The public hostname for a project's stable URL — `<slug>.<zone>`.
 * Throws if CLOUDFLARE_ZONE_NAME isn't configured.
 */
export function projectStableHost(slug: string): string {
  if (!CF_ZONE_NAME) {
    throw new Error('CLOUDFLARE_ZONE_NAME env var required to compose project stable host.');
  }
  return `${slug}.${CF_ZONE_NAME}`;
}

/**
 * The platform CF API token used for DNS + (now) Zone Analytics calls.
 * Exported so `quotas/network-meter.ts` can reuse the same token for the
 * per-project egress query rather than re-reading the env var. Returns null
 * when unset — callers gate on `isCloudflareDnsConfigured()` first.
 */
export function getPlatformCfToken(): string | null {
  return CF_API_TOKEN ?? null;
}

/**
 * The platform apex domain (`CLOUDFLARE_ZONE_NAME`). Exported so the
 * per-project egress code can filter a project's custom domains down to
 * those that live on the platform zone (only those are queryable with the
 * platform token). Returns null when unset.
 */
export function getPlatformZoneName(): string | null {
  return CF_ZONE_NAME ?? null;
}

/**
 * Whether DNS management is configured. Routes can check this to decide
 * whether to call the lifecycle hooks at all — if CF env vars aren't set
 * (e.g. dev environment without CF Tunnel), the project still works,
 * just without the explicit-DNS-per-project behavior.
 */
export function isCloudflareDnsConfigured(): boolean {
  return Boolean(CF_API_TOKEN && CF_TUNNEL_ID && (CF_ZONE_NAME || CF_ZONE_ID));
}

export interface EnsureResult {
  id: string;
  host: string;
  /** true if a new record was created; false if an existing one was reused/updated. */
  created: boolean;
}

/**
 * Idempotent: ensure a CNAME record exists for `<slug>.<zone>` pointing at
 * the tunnel's cfargotunnel.com address (proxied / orange-cloud so CF
 * terminates TLS at the edge).
 *
 * If a record exists with mismatched content (e.g. tunnel ID changed),
 * PATCH it in place. Safe to call on every project create + on backfill.
 */
export async function ensureProjectDnsRecord(slug: string): Promise<EnsureResult | null> {
  if (!CF_TUNNEL_ID) {
    console.warn('[cloudflare/dns] CLOUDFLARE_TUNNEL_ID not set — skipping ensureProjectDnsRecord');
    return null;
  }
  const zoneId = await resolvePlatformZoneId();
  const host = projectStableHost(slug);
  const target = `${CF_TUNNEL_ID}.cfargotunnel.com`;

  const existing = await cfApi<CfDnsRecord[]>('GET', `/zones/${zoneId}/dns_records?name=${encodeURIComponent(host)}`);
  const records = existing.result ?? [];

  const rec = records[0];
  if (rec) {
    if (rec.content === target && rec.type === 'CNAME' && rec.proxied === true) {
      return { id: rec.id, host, created: false };
    }
    // Drifted (tunnel ID changed, or someone flipped proxied off in the
    // dashboard). PATCH it back to what we want.
    await cfApi('PATCH', `/zones/${zoneId}/dns_records/${rec.id}`, {
      type: 'CNAME',
      name: host,
      content: target,
      proxied: true,
    });
    return { id: rec.id, host, created: false };
  }

  const created = await cfApi<{ id: string }>('POST', `/zones/${zoneId}/dns_records`, {
    type: 'CNAME',
    name: host,
    content: target,
    proxied: true,
  });
  const newId = (created.result as { id?: string } | null)?.id;
  if (!newId) {
    throw new Error(`CF API created DNS record for ${host} but response had no id`);
  }
  return { id: newId, host, created: true };
}

/**
 * Delete the DNS record for `<slug>.<zone>`. Safe to call when no record
 * exists (e.g. project created before DNS lifecycle shipped, or concurrent
 * delete race). Loops over all matches in case of duplicate records.
 */
export async function deleteProjectDnsRecord(slug: string): Promise<{ host: string; deleted: boolean }> {
  if (!CF_TUNNEL_ID) {
    console.warn('[cloudflare/dns] CLOUDFLARE_TUNNEL_ID not set — skipping deleteProjectDnsRecord');
    return { host: '', deleted: false };
  }
  const zoneId = await resolvePlatformZoneId();
  const host = projectStableHost(slug);

  const existing = await cfApi<CfDnsRecord[]>('GET', `/zones/${zoneId}/dns_records?name=${encodeURIComponent(host)}`);
  for (const rec of existing.result ?? []) {
    await cfApi('DELETE', `/zones/${zoneId}/dns_records/${rec.id}`);
  }
  return { host, deleted: true };
}

/**
 * Boot-time backfill: ensure every existing project has a DNS record.
 * Idempotent — safe to re-run on every boot. Logs progress but doesn't
 * crash the server if CF API is unreachable (projects can still deploy
 * without DNS; they just won't be reachable via stable URL until CF is up).
 *
 * Does NOT remove orphaned DNS records (slugs that no longer belong to any
 * project). Too risky to do automatically — if the projects DB is briefly
 * empty during a migration, we'd wipe every project's DNS. Operators can
 * clean up orphans via the CF dashboard.
 */
export async function backfillProjectDnsRecords(slugs: string[]): Promise<void> {
  if (!isCloudflareDnsConfigured()) {
    console.log('[cloudflare/dns] not configured — skipping DNS backfill');
    return;
  }
  if (slugs.length === 0) return;
  console.log(`[cloudflare/dns] backfilling DNS for ${slugs.length} project(s)`);
  let created = 0;
  let failed = 0;
  for (const slug of slugs) {
    try {
      const r = await ensureProjectDnsRecord(slug);
      if (r?.created) created++;
    } catch (err) {
      failed++;
      console.error(`[cloudflare/dns] backfill failed for ${slug}:`, err);
    }
  }
  console.log(
    `[cloudflare/dns] backfill done — ${created} created, ${slugs.length - created - failed} already existed, ${failed} failed`
  );
}
