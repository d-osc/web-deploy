import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import { Resolver } from 'node:dns/promises';
import type {
  ApiError,
  CustomDomainDiagnosis,
  CustomDomainProbe,
  CustomDomainReprobeResult,
  Project,
} from '@web-deploy/shared-types';
import { listProjects, saveProjects } from '../db/projects.ts';
import {
  requirePatScope,
  requireProjectAccess,
} from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import {
  ensureTunnelHostnameRule,
  hostnameCoveredByRules,
  listTunnelIngressRules,
  removeTunnelHostnameRule,
  userTunnelCnameTarget,
  type UserCloudflareCreds,
} from '../cloudflare/tunnel.ts';
import {
  getProjectCloudflareCreds,
  getProjectCloudflaredStatus,
  restartProjectCloudflaredDeployment,
} from '../cloudflare/user-cf.ts';
import { applyCustomDomainsToIngress } from '@web-deploy/deploy-orchestrator';
import { getIngress, getService, getServiceEndpoints } from '@web-deploy/k8s-client';

/**
 * Hostname validation regex — at least one dot, lowercase ASCII letters/
 * digits/hyphens per label (1-63 chars), total ≤ 253 chars. Matches the
 * standard DNS label rules. We require lowercase so two domains that differ
 * only in case (`Foo.com` vs `foo.com`) don't both end up on the same project
 * as separate entries — DNS is case-insensitive so they'd collide.
 */
const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Dedicated DNS resolver that hits PUBLIC resolvers (Cloudflare 1.1.1.1,
 * Google 8.8.8.8) instead of the system/pod default from /etc/resolv.conf.
 *
 * Why this matters for custom-domain verification:
 *   1. We're validating the user's PUBLIC CNAME — a public resolver sees the
 *      same answer anyone on the internet would, which is what actually
 *      determines whether traffic will reach us. The pod's CoreDNS might be
 *      cached, split-horizon, or stale.
 *   2. Pod DNS (CoreDNS in k8s) can intermittently refuse connections
 *      (ECONNREFUSED during CoreDNS pod restarts / node DNS conntrack issues).
 *      Public resolvers are highly available and don't have this failure mode.
 *   3. Windows dev / corporate DNS can hijack NXDOMAIN or refuse c-ares
 *      queries in ways that make verification flaky locally.
 *
 * c-ares automatically fails over between the two servers in the list, so
 * a transient issue with 1.1.1.1 transparently retries on 8.8.8.8 before
 * surfacing an error.
 *
 * Created once at module load (not per request) — `Resolver` is reusable and
 * connection-pooled.
 */
const publicDns = new Resolver();
publicDns.setServers(['1.1.1.1', '8.8.8.8']);

/**
 * Cloudflare's published IPv4 edge ranges. When a CF-proxied (orange cloud)
 * CNAME is queried via public DNS, CF's edge flattens it to A records at
 * these IPs instead of returning the underlying CNAME target.
 *
 * This is the root cause of the "ENODATA forever" bug we had pre-M7.6.1:
 * our verify route only queried CNAME records, but a correctly-configured
 * proxied CNAME returns NO CNAME — only A records at CF's edge. So users
 * who followed our instructions ("must be proxied orange cloud") got
 * stuck in an infinite retry loop.
 *
 * Fix: when the CNAME lookup returns nothing, fall back to A records and
 * check if they're all in these ranges. If so, the CNAME is correctly
 * configured + proxied — just hidden behind CF's proxy.
 *
 * Source: https://www.cloudflare.com/ips/ (IPv4 block). Update quarterly or
 * if a verify ever unexpectedly fails for a known-correct CF-proxied domain.
 */
const CF_IPV4_RANGES = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];

function ipToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  // >>> 0 keeps the result unsigned (JS bitwise is signed by default).
  return (((nums[0]! << 24) | (nums[1]! << 16) | (nums[2]! << 8) | nums[3]!) >>> 0);
}

function isInCidr(ip: string, cidr: string): boolean {
  const slash = cidr.indexOf('/');
  if (slash === -1) return false;
  const range = cidr.slice(0, slash);
  const bits = Number(cidr.slice(slash + 1));
  const ipInt = ipToInt(ip);
  const rangeInt = ipToInt(range);
  if (ipInt === null || rangeInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) {
    return false;
  }
  if (bits === 0) return true;
  const mask = (0xFFFFFFFF << (32 - bits)) >>> 0;
  return (ipInt & mask) === (rangeInt & mask);
}

function isCloudflareIpv4(ip: string): boolean {
  return CF_IPV4_RANGES.some((cidr) => isInCidr(ip, cidr));
}

function badRequest(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'bad_request', message };
  ctx.res.json(body, 400);
}

function conflict(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'conflict', message };
  ctx.res.json(body, 409);
}

function notFound(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'not_found', message };
  ctx.res.json(err, 404);
}

/**
 * Validate a hostname proposed for attachment to a project.
 *
 * Returns a normalized (lowercased, trimmed) hostname on success, or an
 * error message string explaining why it's rejected. Rules:
 *   - non-empty string, ≤ 253 chars total
 *   - matches HOSTNAME_RE (DNS-safe labels, at least one dot)
 *   - NOT under our own zone (would collide with project-stable URLs like
 *     `<slug>.<APPS_BASE_DOMAIN>` — letting a user claim `foo.d-osc.com`
 *     would either shadow an existing project's stable URL or pre-reserve
 *     a slug they might want later)
 */
function validateHostname(raw: unknown, ownZone: string | undefined): { ok: true; hostname: string } | { ok: false; message: string } {
  if (typeof raw !== 'string') {
    return { ok: false, message: 'hostname must be a string' };
  }
  const hostname = raw.trim().toLowerCase();
  if (!hostname) {
    return { ok: false, message: 'hostname is required' };
  }
  if (hostname.length > 253) {
    return { ok: false, message: 'hostname too long (max 253 chars)' };
  }
  if (!HOSTNAME_RE.test(hostname)) {
    return {
      ok: false,
      message: 'hostname must be a lowercase DNS name (letters, digits, hyphens, at least one dot)',
    };
  }
  // Reject hostnames that end with `.${ownZone}` — would collide with our
  // project-stable DNS. E.g. if APPS_BASE_DOMAIN is d-osc.com, reject
  // `foo.d-osc.com` (could shadow project foo's stable URL) and `d-osc.com`
  // itself (apex is the operator's namespace).
  if (ownZone) {
    const suffix = `.${ownZone}`;
    if (hostname === ownZone || hostname.endsWith(suffix)) {
      return {
        ok: false,
        message: `hostname is under this platform's zone (${ownZone}) — use the project's stable URL instead of attaching a custom domain`,
      };
    }
  }
  return { ok: true, hostname };
}

/**
 * Find any OTHER project that already has `hostname` attached. Domains are
 * globally unique — one hostname can only point at one project at a time
 * (otherwise the CNAME → tunnel rule → ingress rule chain would be ambiguous).
 *
 * Returns the conflicting project's id (or null when free). Used by the add
 * route to reject with 409 Conflict so the user gets a clear message.
 */
async function findProjectWithHostname(
  hostname: string,
  excludeProjectId: string
): Promise<string | null> {
  const all = await listProjects();
  for (const p of all) {
    if (p.id === excludeProjectId) continue;
    if ((p.customDomains ?? []).some((d) => d.hostname === hostname)) {
      return p.id;
    }
  }
  return null;
}

/**
 * Load the project owner's CF credentials. Returns the creds on success; on
 * failure, sends a 400 and returns null (caller must early-return). Used by
 * the add/verify/remove routes — they all need the owner's tunnel to mutate
 * Public Hostname rules.
 *
 * Two error cases:
 *   - Project has no owner (legacy, pre-multi-user, not yet claimed) → 400
 *     with a claim-admin hint. Custom domains require a real owner so we know
 *     which user's CF account to route through.
 *   - Owner hasn't connected CF → 400 with a "connect in /settings" hint.
 *     The dashboard pre-empts this by hiding the add form when
 *     `project.cloudflare.selected` is undefined (no owner account + no
 *     platform default).
 */
async function resolveProjectCreds(
  ctx: ServerRouteContext,
  project: Project
): Promise<UserCloudflareCreds | null> {
  if (!project.ownerId) {
    badRequest(ctx, 'This project has no owner. Claim-admin must reassign it before custom domains can be attached.');
    return null;
  }
  const creds = await getProjectCloudflareCreds(project);
  if (!creds) {
    badRequest(
      ctx,
      'This project needs a Cloudflare account — either the owner connects one in /settings and binds the project, or the operator configures a platform default via .env.'
    );
    return null;
  }
  return creds;
}

export function registerCustomDomainRoutes(api: ServerRouter): void {
  // ─── Add custom domain ──────────────────────────────────────────────────
  // Body: { hostname: string }
  // Creates a pending entry; user then adds a CNAME at their registrar and
  // clicks Verify. Validation rejects our-own-zone hostnames + duplicates
  // globally (one hostname → one project invariant).
  //
  // NOTE: add doesn't actually need owner creds (it only persists a pending
  // entry), but we still gate on owner CF being connected — there's no point
  // letting a user add a domain they can't possibly verify. The dashboard
  // hides the form in this state too; this is the API-side guard.
  api.post('/api/projects/:projectId/domains', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.projectId as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const body = ctx.body as { hostname?: unknown } | undefined;
    const ownZone = process.env.APPS_BASE_DOMAIN;
    const parsed = validateHostname(body?.hostname, ownZone);
    if (!parsed.ok) {
      badRequest(ctx, parsed.message);
      return;
    }
    const hostname = parsed.hostname;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === projectId);
    if (!existing) {
      notFound(ctx, `project ${projectId} not found`);
      return;
    }
    // Already attached to THIS project? Idempotent success — return current
    // state without creating a duplicate entry or auditing.
    if ((existing.customDomains ?? []).some((d) => d.hostname === hostname)) {
      ctx.res.json(existing);
      return;
    }
    // Gate on resolvable CF account — see resolveProjectCreds comment. Done AFTER the
    // idempotency check so a re-POST of an existing domain doesn't fail just
    // because the owner's CF lapsed.
    if (!(await resolveProjectCreds(ctx, existing))) return;
    // Attached to a DIFFERENT project? Reject with 409 — hostname must be
    // unique platform-wide (DNS + tunnel + ingress chain is one-to-one).
    const conflictProject = await findProjectWithHostname(hostname, projectId);
    if (conflictProject) {
      conflict(
        ctx,
        `Domain ${hostname} is already attached to another project. Remove it there first.`
      );
      return;
    }

    const updated: Project = {
      ...existing,
      customDomains: [
        ...(existing.customDomains ?? []),
        {
          hostname,
          status: 'pending',
          addedAt: new Date().toISOString(),
        },
      ],
    };
    const next = projects.map((p) => (p.id === projectId ? updated : p));
    await saveProjects(next);

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.domain.add',
      projectId,
      targetResourceId: hostname,
      metadata: { hostname },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.domain.add:', err));

    ctx.res.json(updated, 201);
  });

  // ─── Verify custom domain ───────────────────────────────────────────────
  // Triggered by the user clicking "Verify" in the dashboard after they've
  // added the CNAME at their registrar. Performs a DNS lookup; if the
  // resolved CNAME matches `<TUNNEL_ID>.cfargotunnel.com`, mark active and
  // provision the CF Tunnel rule + Ingress Host rule. On mismatch, mark
  // failed with lastError so the dashboard can show what was expected.
  api.post('/api/projects/:projectId/domains/:hostname/verify', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.projectId as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const hostnameRaw = decodeURIComponent(ctx.params.hostname as string);
    const ownZone = process.env.APPS_BASE_DOMAIN;
    const parsed = validateHostname(hostnameRaw, ownZone);
    if (!parsed.ok) {
      badRequest(ctx, parsed.message);
      return;
    }
    const hostname = parsed.hostname;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === projectId);
    if (!existing) {
      notFound(ctx, `project ${projectId} not found`);
      return;
    }
    const entry = (existing.customDomains ?? []).find((d) => d.hostname === hostname);
    if (!entry) {
      notFound(ctx, `domain ${hostname} not attached to project ${projectId}`);
      return;
    }

    // Load the project's resolved CF creds — required to (a) compute the
    // expected CNAME target (project's selected tunnel) and (b) provision
    // the tunnel ingress rule on that tunnel.
    const ownerCreds = await resolveProjectCreds(ctx, existing);
    if (!ownerCreds) return;
    const expectedTarget = userTunnelCnameTarget(ownerCreds.tunnelId);

    // DNS lookup via the public resolver (see `publicDns` above). Returns an
    // array of CNAME record strings. Transient/missing-record errors are
    // treated as "not yet propagated" so the user can retry without seeing a
    // 500 — only genuinely unexpected errors bubble up as server-side logs.
    let resolved: string[] = [];
    let dnsError: string | null = null;
    try {
      resolved = await publicDns.resolveCname(hostname);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      // Soft errors = treat as "not yet propagated / retry later". Includes:
      //   ENOTFOUND    — no records exist for this name (CNAME not added yet)
      //   ENODATA      — name exists but has no CNAME records. IMPORTANT:
      //                  for CF-proxied CNAMEs this is the EXPECTED response
      //                  once propagation completes — CF's edge flattens the
      //                  CNAME to A records, so a CNAME query returns ENODATA
      //                  even when setup is correct. We fall through to the
      //                  A-record check below before declaring failure.
      //   EAI_AGAIN    — temporary resolver failure, retry
      //   ECONNREFUSED — resolver refused (rare with public DNS; usually means
      //                  egress is blocked — treat as retry-able)
      //   ESERVFAIL    — upstream returned SERVFAIL (often DNSSEC or propagation)
      if (
        code === 'ENOTFOUND' ||
        code === 'ENODATA' ||
        code === 'EAI_AGAIN' ||
        code === 'ECONNREFUSED' ||
        code === 'ESERVFAIL'
      ) {
        dnsError = code;
      } else {
        console.error(`[custom-domains] DNS lookup failed for ${hostname}:`, err);
        dnsError = (err as Error).message.slice(0, 240);
      }
    }

    const cnameMatched = resolved.some(
      (r) => r.toLowerCase() === expectedTarget.toLowerCase()
    );

    // CF-proxied CNAME fallback. When the user configures the CNAME with
    // orange cloud ON (which we instruct them to do — see the "Record must
    // be Proxied" hint in the dashboard), CF's edge flattens it to A
    // records at CF's IP ranges. The CNAME itself is hidden from public
    // DNS, so resolveCname returns ENODATA. Without this fallback, every
    // correctly-configured proxied custom domain would loop on "DNS lookup
    // failed (ENODATA)" forever.
    //
    // Acceptance criteria: ALL A records for the hostname must be in CF's
    // ranges. If even one isn't, the user likely has the proxy OFF (gray
    // cloud) or pointed at a non-CF target — surface a specific error
    // rather than silently accepting a half-correct setup.
    let aRecords: string[] = [];
    let aRecordError: string | null = null;
    if (!cnameMatched) {
      try {
        aRecords = await publicDns.resolve4(hostname);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'ENOTFOUND' && code !== 'ENODATA') {
          console.error(`[custom-domains] A lookup failed for ${hostname}:`, err);
          aRecordError = code ?? (err as Error).message.slice(0, 120);
        }
        // ENOTFOUND/ENODATA here is expected — either DNS hasn't propagated
        // at all, or the user hasn't added any record. Leave aRecords empty;
        // the no-match branch below produces the right "propagating" message.
      }
    }
    const aRecordsExist = aRecords.length > 0;
    const aRecordsAreCf = aRecordsExist && aRecords.every((ip) => isCloudflareIpv4(ip));
    const matched = cnameMatched || aRecordsAreCf;

    if (matched) {
      // Provision CF Tunnel rule + Ingress Host rule BEFORE flipping status
      // to active, so traffic starts flowing the instant the user sees
      // "active" in the UI. The two systems are independent — a failure in
      // one is recorded as a warning but does NOT skip the other, because
      // partial provisioning is better than all-or-nothing (the dashboard
      // shows "active" and traffic flows as soon as the missing piece is
      // fixed, without the user needing to re-verify).
      let tunnelError: string | null = null;
      let ingressError: string | null = null;
      try {
        // If a wildcard ingress rule on this tunnel already covers the
        // hostname (e.g. `*.d-osc.com` set up at Settings → Cloudflare),
        // piggyback on it instead of creating a redundant per-host rule.
        // Same effect on routing — wildcard subsumes the per-host match.
        const existingRules = await listTunnelIngressRules(
          ownerCreds.apiToken,
          ownerCreds.accountId,
          ownerCreds.tunnelId
        );
        const coverage = hostnameCoveredByRules(hostname, existingRules);
        if (coverage.covered) {
          console.log(
            `[custom-domains] ${hostname} already covered by tunnel rule '${coverage.byRule}' — skipping per-host rule creation`
          );
        } else {
          await ensureTunnelHostnameRule(
            ownerCreds.apiToken,
            ownerCreds.accountId,
            ownerCreds.tunnelId,
            hostname
          );
        }
      } catch (err) {
        tunnelError = `Tunnel rule provisioning failed: ${(err as Error).message.slice(0, 200)}`;
      }
      // Ingress patch runs unconditionally — it's a separate system from the
      // CF Tunnel and a tunnel-side failure shouldn't block Host-rule setup
      // (the rule is harmless if the tunnel isn't routing yet, and vice versa).
      try {
        const activeHosts = (existing.customDomains ?? [])
          .filter((d) => d.status === 'active' && d.hostname !== hostname)
          .map((d) => d.hostname);
        // Include this hostname in the active set we pass to the patch.
        await applyCustomDomainsToIngress(projectId, existing.slug, [...activeHosts, hostname]);
      } catch (err) {
        ingressError = `Ingress patch failed: ${(err as Error).message.slice(0, 200)}`;
      }
      // Combine any errors into one lastError string (preserve both messages
      // so the dashboard can show what worked and what didn't).
      const provisioningError = [tunnelError, ingressError]
        .filter((e) => e !== null)
        .join(' | ') || null;

      const updatedEntry = {
        ...entry,
        status: 'active' as const,
        verifiedAt: entry.verifiedAt ?? new Date().toISOString(),
        ...(provisioningError ? { lastError: provisioningError } : { lastError: undefined }),
      };
      const updatedProject: Project = {
        ...existing,
        customDomains: (existing.customDomains ?? []).map((d) =>
          d.hostname === hostname ? updatedEntry : d
        ),
      };
      const next = projects.map((p) => (p.id === projectId ? updatedProject : p));
      await saveProjects(next);

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'project.domain.verify',
        projectId,
        targetResourceId: hostname,
        metadata: { success: true, ...(provisioningError ? { warning: provisioningError } : {}) },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] project.domain.verify:', err));

      ctx.res.json(updatedProject);
      return;
    }

    // No match — flip to failed with a helpful lastError explaining what's
    // expected. Three distinct cases so the user knows exactly what to fix:
    //   1. A records exist but aren't CF IPs → CNAME added but proxy is OFF
    //      (gray cloud). They toggled the proxy off in CF dashboard, or never
    //      turned it on. CF Tunnel requires the proxy ON to route.
    //   2. CNAME resolved but to the wrong target → typo, or they pointed at
    //      a different tunnel. Show expected vs actual.
    //   3. No DNS records at all (ENODATA/ENOTFOUND on both CNAME and A) →
    //      CNAME not added yet OR DNS still propagating. Tell them to wait.
    let reason: string;
    if (aRecordsExist && !aRecordsAreCf) {
      reason =
        `DNS for ${hostname} resolved to A records [${aRecords.join(', ')}] but these aren't Cloudflare edge IPs. ` +
        `The CNAME is added but the proxy is OFF (gray cloud / DNS-only). ` +
        `Edit the record at your Cloudflare zone, toggle the proxy ON (orange cloud), and retry.`;
    } else if (resolved.length > 0) {
      reason =
        `CNAME for ${hostname} resolved to ${resolved.join(', ')} — expected ${expectedTarget}. ` +
        `Check that you added the CNAME at the right zone and that it points at ${expectedTarget}.`;
    } else {
      const code = dnsError ?? aRecordError;
      reason = code
        ? `DNS lookup failed (${code}). No CNAME or A records found yet — wait a minute for DNS to propagate after adding the CNAME, then retry.`
        : `No DNS records found for ${hostname}. Add the CNAME pointing to ${expectedTarget} at your zone, then retry.`;
    }
    const updatedEntry = {
      ...entry,
      status: 'failed' as const,
      lastError: reason.slice(0, 500),
    };
    const updatedProject: Project = {
      ...existing,
      customDomains: (existing.customDomains ?? []).map((d) =>
        d.hostname === hostname ? updatedEntry : d
      ),
    };
    const next = projects.map((p) => (p.id === projectId ? updatedProject : p));
    await saveProjects(next);

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.domain.verify',
      projectId,
      targetResourceId: hostname,
      metadata: { success: false, reason: reason.slice(0, 240) },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.domain.verify:', err));

    ctx.res.json(updatedProject);
  });

  // ─── Remove custom domain ───────────────────────────────────────────────
  // Removes the entry from the project, the CF Tunnel rule, and the Ingress
  // Host rule. All three are best-effort — a failure in one doesn't block
  // the others (the user can fix orphaned rules via CF dashboard if needed).
  api.delete('/api/projects/:projectId/domains/:hostname', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.projectId as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const hostnameRaw = decodeURIComponent(ctx.params.hostname as string);
    const ownZone = process.env.APPS_BASE_DOMAIN;
    const parsed = validateHostname(hostnameRaw, ownZone);
    if (!parsed.ok) {
      badRequest(ctx, parsed.message);
      return;
    }
    const hostname = parsed.hostname;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === projectId);
    if (!existing) {
      notFound(ctx, `project ${projectId} not found`);
      return;
    }
    const entry = (existing.customDomains ?? []).find((d) => d.hostname === hostname);
    if (!entry) {
      // Idempotent — already gone. 204 so the client doesn't error on a
      // double-delete (e.g. retry after timeout).
      ctx.res.writeHead(204);
      ctx.res.end();
      return;
    }

    // Compute remaining active hosts (excluding the one being removed) so we
    // can re-patch the Ingress to drop just this hostname's rule.
    const remainingHosts = (existing.customDomains ?? [])
      .filter((d) => d.hostname !== hostname && d.status === 'active')
      .map((d) => d.hostname);

    const updatedProject: Project = {
      ...existing,
      customDomains: (existing.customDomains ?? []).filter((d) => d.hostname !== hostname),
    };
    const next = projects.map((p) => (p.id === projectId ? updatedProject : p));
    await saveProjects(next);

    // Determinate cleanup of CF Tunnel rule on the project's selected tunnel:
    // awaited (with catch+log so failure doesn't break the response) so the
    // response doesn't return until CF confirms the rule is gone. This
    // guarantees the domain stops routing through the tunnel immediately,
    // rather than relying on the user's CNAME going away. Consistent with
    // the delete-project handler's CF cleanup loop.
    //
    // Resolved creds may be missing (owner removed the bound account, or
    // platform default not configured) — skip CF cleanup in that case; the
    // orphaned rule is harmless because the tunnel itself is gone server-side.
    const projectCreds = await getProjectCloudflareCreds(existing);
    if (projectCreds) {
      await removeTunnelHostnameRule(
        projectCreds.apiToken,
        projectCreds.accountId,
        projectCreds.tunnelId,
        hostname
      ).catch((err) =>
        console.error(`[custom-domains] removeTunnelHostnameRule ${hostname}:`, err)
      );
    }
    // Patch the Ingress to drop this hostname's rule. Also awaited for the
    // same determinism reason — the response should not return until k8s
    // confirms the Host rule is gone, so the next request to this hostname
    // is guaranteed to hit nginx's 404 instead of the just-removed backend.
    await applyCustomDomainsToIngress(projectId, existing.slug, remainingHosts).catch((err) =>
      console.error(`[custom-domains] applyCustomDomainsToIngress on remove ${hostname}:`, err)
    );

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.domain.remove',
      projectId,
      targetResourceId: hostname,
      metadata: { hostname, wasActive: entry.status === 'active' },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.domain.remove:', err));

    ctx.res.writeHead(204);
    ctx.res.end();
  });

  // ─── Diagnose a custom domain ────────────────────────────────────────────
  // GET /api/projects/:projectId/domains/:hostname/diagnose
  //
  // Returns a snapshot of the three things that could be wrong when a custom
  // domain is stuck on pending/failed or hitting CF Error 1033:
  //   1. DNS — does public DNS resolve to the tunnel? (CNAME match OR A
  //      records in CF edge ranges, same logic as verify)
  //   2. Tunnel rules — is there a Public Hostname rule for this hostname?
  //   3. Connector — is the cloudflared Deployment Ready?
  //
  // Pure read — no side effects. Used by the dashboard's "Diagnose" button
  // to surface a checklist of what's wrong so the user can decide whether
  // to wait, fix DNS, or hit "Re-provision".
  api.get('/api/projects/:projectId/domains/:hostname/diagnose', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.projectId as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;

    const hostnameRaw = decodeURIComponent(ctx.params.hostname as string);
    const ownZone = process.env.APPS_BASE_DOMAIN;
    const parsed = validateHostname(hostnameRaw, ownZone);
    if (!parsed.ok) {
      badRequest(ctx, parsed.message);
      return;
    }
    const hostname = parsed.hostname;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === projectId);
    if (!existing) {
      notFound(ctx, `project ${projectId} not found`);
      return;
    }
    const entry = (existing.customDomains ?? []).find((d) => d.hostname === hostname);
    if (!entry) {
      notFound(ctx, `domain ${hostname} not attached to project ${projectId}`);
      return;
    }

    // Resolve creds + expected CNAME target — needed for DNS + rule checks.
    // If creds can't be resolved (no platform default + no user account),
    // surface that as part of the diagnosis rather than 400-ing.
    const creds = await getProjectCloudflareCreds(existing);
    const expectedTarget = creds ? userTunnelCnameTarget(creds.tunnelId) : null;
    const connectorInfo = await getProjectCloudflaredStatus(existing);

    // DNS check — same logic as verify (CNAME match OR CF-edge A records).
    let cnameRecords: string[] = [];
    let aRecords: string[] = [];
    let dnsError: string | null = null;
    try {
      cnameRecords = await publicDns.resolveCname(hostname);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (
        code !== 'ENOTFOUND' &&
        code !== 'ENODATA' &&
        code !== 'EAI_AGAIN' &&
        code !== 'ECONNREFUSED' &&
        code !== 'ESERVFAIL'
      ) {
        dnsError = (err as Error).message.slice(0, 120);
      } else {
        dnsError = code;
      }
    }
    try {
      aRecords = await publicDns.resolve4(hostname);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code && code !== 'ENOTFOUND' && code !== 'ENODATA' && !dnsError) {
        dnsError = code;
      }
    }
    const cnameMatches =
      !!expectedTarget &&
      cnameRecords.some((r) => r.toLowerCase() === expectedTarget.toLowerCase());
    const aRecordsAreCf = aRecords.length > 0 && aRecords.every((ip) => isCloudflareIpv4(ip));

    // Tunnel rule check — list rules currently on the tunnel + look for ours.
    let rules: Array<{ hostname?: string; service: string }> = [];
    let tunnelRuleError: string | null = null;
    if (creds) {
      try {
        rules = await listTunnelIngressRules(creds.apiToken, creds.accountId, creds.tunnelId);
      } catch (err) {
        tunnelRuleError = (err as Error).message.slice(0, 200);
      }
    }
    // Tunnel rule check — exact match OR wildcard coverage (e.g. the
    // hostname is `test.d-osc.com` and the tunnel has `*.d-osc.com`).
    // Both mean CF Tunnel will route the request; diagnose should report
    // either as "rule present" so the user isn't told to re-add a per-host
    // rule they don't need.
    const coverage = hostnameCoveredByRules(hostname, rules);
    const hasRuleForHostname = coverage.covered;
    const coveredByWildcard = coverage.covered && coverage.byRule !== hostname;

    // k8s routing check — the layer AFTER cloudflared. CF Tunnel forwards
    // to ingress-nginx, which needs (a) an Ingress rule for this hostname
    // and (b) ready endpoints on the app Service. Missing rule or zero
    // ready endpoints is the most common cause of HTTP 503 once DNS + CF
    // Tunnel are correctly configured.
    const appsNamespace = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';
    const stableIngressName = `app-${projectId}-stable`;
    const stableServiceName = `app-${projectId}-stable`;
    let ingressExists = false;
    let ingressHasRule = false;
    let serviceExists = false;
    let endpoints: { ready: number; total: number } | null = null;
    let k8sRoutingError: string | null = null;
    try {
      const ingress = await getIngress(appsNamespace, stableIngressName);
      if (ingress) {
        ingressExists = true;
        ingressHasRule = (ingress.spec?.rules ?? []).some((r) => r.host === hostname);
      }
      const service = await getService(appsNamespace, stableServiceName);
      if (service) {
        serviceExists = true;
        endpoints = await getServiceEndpoints(appsNamespace, stableServiceName).catch(() => null);
      }
    } catch (err) {
      k8sRoutingError = (err as Error).message.slice(0, 200);
    }
    const hasReadyEndpoints = (endpoints?.ready ?? 0) > 0;

    // Compute the verdict — single root-cause if possible, else 'multiple-issues'.
    const dnsOk = cnameMatches || aRecordsAreCf;
    const ruleOk = hasRuleForHostname;
    const connectorOk = connectorInfo.status?.ready === true;
    const ingressOk = ingressExists && ingressHasRule;
    const appOk = serviceExists && hasReadyEndpoints;
    let verdict: CustomDomainDiagnosis['verdict'];
    if (dnsOk && ruleOk && connectorOk && ingressOk && appOk) {
      verdict = 'ok';
    } else if (dnsOk && ruleOk && connectorOk && !ingressOk && serviceExists) {
      // DNS + tunnel + connector all fine, Ingress rule missing but app is
      // deployed — this is the case Re-provision fixes (it re-applies the
      // k8s Ingress with the hostname rule).
      verdict = 'ingress-missing';
    } else if (dnsOk && ruleOk && connectorOk && ingressOk && !appOk) {
      // Everything routes but no ready app pods — user needs to deploy (or
      // wait for a deployment in flight). Re-provision won't help.
      verdict = 'app-not-ready';
    } else if (!dnsOk && ruleOk && connectorOk && ingressOk && appOk) {
      verdict = 'dns-pending';
    } else if (dnsOk && !ruleOk && connectorOk && ingressOk && appOk) {
      verdict = 'rule-missing';
    } else if (dnsOk && ruleOk && !connectorOk && ingressOk && appOk) {
      verdict = 'connector-down';
    } else {
      verdict = 'multiple-issues';
    }

    const diagnosis: CustomDomainDiagnosis = {
      hostname,
      expectedCnameTarget: expectedTarget ?? '(no Cloudflare account bound)',
      tunnelSource: connectorInfo.source,
      tunnelId: creds?.tunnelId ?? '(unresolved)',
      dns: {
        cnameRecords,
        aRecords,
        cnameMatches,
        aRecordsAreCloudflare: aRecordsAreCf,
        error: dnsError,
      },
      tunnelRules: {
        hasRuleForHostname,
        coveredByWildcard,
        rules,
        error: tunnelRuleError,
      },
      connector: {
        deploymentName: connectorInfo.deploymentName,
        namespace: connectorInfo.namespace,
        status: connectorInfo.status
          ? {
              ready: connectorInfo.status.ready,
              readyReplicas: connectorInfo.status.readyReplicas,
              failed: connectorInfo.status.failed,
              failureReason: connectorInfo.status.failureReason,
            }
          : null,
      },
      k8sRouting: {
        ingressName: stableIngressName,
        ingressExists,
        hasRuleForHostname: ingressHasRule,
        serviceName: stableServiceName,
        serviceExists,
        endpoints,
        error: k8sRoutingError,
      },
      verdict,
    };

    ctx.res.json(diagnosis);
  });

  // ─── Re-provision a custom domain ────────────────────────────────────────
  // POST /api/projects/:projectId/domains/:hostname/reprobe
  //
  // Force-fix for CF Error 1033 (tunnel has no route) AND HTTP 503 (no
  // matching ingress rule / no ready app pods). Does three things:
  //   1. Re-runs `ensureTunnelHostnameRule` — in case the rule was never
  //      actually created (the verify route logs but doesn't fail on this).
  //   2. Restarts the cloudflared Deployment backing this project to force
  //      the connector to re-pull its Public Hostname rules from CF's
  //      control plane. Stale config is the most common 1033 cause.
  //   3. Re-applies `applyCustomDomainsToIngress` to fix missing k8s
  //      Ingress rules — covers the case where the user added the domain
  //      BEFORE the first successful deploy (applyCustomDomainsToIngress
  //      silently no-op'd then) and the deploy later missed baking in
  //      this hostname.
  //   4. Returns what was done so the UI can confirm + re-check DNS.
  //
  // For platform-default bindings this restarts the operator's cloudflared
  // Deployment — affecting every project on platform-default. Accepted
  // because the operator Deployment is HA (2 replicas) and rolling-update
  // preserves availability.
  //
  // PAT-gated to 'write' — destructive (causes ~10s of 5xx on the operator
  // tunnel if mid-rollout).
  api.post('/api/projects/:projectId/domains/:hostname/reprobe', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.projectId as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const hostnameRaw = decodeURIComponent(ctx.params.hostname as string);
    const ownZone = process.env.APPS_BASE_DOMAIN;
    const parsed = validateHostname(hostnameRaw, ownZone);
    if (!parsed.ok) {
      badRequest(ctx, parsed.message);
      return;
    }
    const hostname = parsed.hostname;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === projectId);
    if (!existing) {
      notFound(ctx, `project ${projectId} not found`);
      return;
    }
    const entry = (existing.customDomains ?? []).find((d) => d.hostname === hostname);
    if (!entry) {
      notFound(ctx, `domain ${hostname} not attached to project ${projectId}`);
      return;
    }

    // Resolve creds. Unlike verify, we DON'T 400 when missing — surface it
    // in the result so the user sees a coherent story ("nothing was done
    // because the project has no CF account").
    const creds = await getProjectCloudflareCreds(existing);

    let tunnelRuleEnsured = false;
    let tunnelRuleError: string | null = null;
    if (creds) {
      try {
        // Match verify's wildcard-aware skip: if an existing rule (exact or
        // wildcard) already routes this hostname, don't add a per-host rule.
        // The reprobe caller still wants the truth, so we report success on
        // coverage even though we didn't write a new rule.
        const existingRules = await listTunnelIngressRules(
          creds.apiToken,
          creds.accountId,
          creds.tunnelId
        );
        const coverage = hostnameCoveredByRules(hostname, existingRules);
        if (coverage.covered) {
          console.log(
            `[custom-domains] reprobe: ${hostname} already covered by tunnel rule '${coverage.byRule}' — skipping per-host rule creation`
          );
        } else {
          await ensureTunnelHostnameRule(
            creds.apiToken,
            creds.accountId,
            creds.tunnelId,
            hostname
          );
        }
        tunnelRuleEnsured = true;
      } catch (err) {
        tunnelRuleError = (err as Error).message.slice(0, 200);
      }
    } else {
      tunnelRuleError = 'Project has no Cloudflare account bound — add one in /settings or ask the operator to configure the platform default.';
    }

    // Restart the cloudflared Deployment. Best-effort — failure here is
    // surfaced but doesn't undo the rule provisioning.
    let connectorRestarted = false;
    let connectorRestartError: string | null = null;
    try {
      connectorRestarted = await restartProjectCloudflaredDeployment(existing);
      if (!connectorRestarted) {
        connectorRestartError = 'cloudflared Deployment does not exist — for user accounts, this means the account was added but the Deployment never came up. Remove and re-add the account in /settings.';
      }
    } catch (err) {
      connectorRestartError = (err as Error).message.slice(0, 200);
    }

    // Re-apply k8s Ingress rules. The verify route already does this on
    // first success, but if the user added the custom domain BEFORE the
    // first successful deploy (which creates the stable Ingress), the
    // applyCustomDomainsToIngress call silently no-op'd (logs "will be
    // created on first deploy"). Once the deploy lands, the stable Ingress
    // gets the project's customDomains baked in — but if the user added
    // MORE custom domains after that point, or if the bake-in was missed,
    // this call is the catch-all. Surfaces HTTP 503 cases where the
    // CF-side routing is fine but ingress-nginx has no rule for the host.
    let ingressEnsured = false;
    let ingressEnsureError: string | null = null;
    try {
      // Re-apply with the full set of active hosts + this one so we don't
      // accidentally drop existing rules.
      const activeHosts = (existing.customDomains ?? [])
        .filter((d) => d.status === 'active' && d.hostname !== hostname)
        .map((d) => d.hostname);
      await applyCustomDomainsToIngress(projectId, existing.slug, [...activeHosts, hostname]);
      ingressEnsured = true;
    } catch (err) {
      ingressEnsureError = (err as Error).message.slice(0, 200);
    }

    // Flip the domain to pending so the UI re-shows the verify CTA (the
    // connector needs ~30s to come back up + pull config; the user can
    // hit verify once it has). Preserve lastError as a hint of what was
    // attempted.
    const attemptedMsg = [
      tunnelRuleEnsured ? 'CF rule re-provisioned' : null,
      connectorRestarted ? 'connector restarted' : null,
      ingressEnsured ? 'k8s Ingress re-applied' : null,
    ]
      .filter(Boolean)
      .join(' + ') || 'no changes applied';
    const updatedEntry = {
      ...entry,
      status: 'pending' as const,
      lastError: `Re-provisioning: ${attemptedMsg}. Wait ~30s for the connector to reload config, then click Verify.`,
    };
    const updatedProject: Project = {
      ...existing,
      customDomains: (existing.customDomains ?? []).map((d) =>
        d.hostname === hostname ? updatedEntry : d
      ),
    };
    const next = projects.map((p) => (p.id === projectId ? updatedProject : p));
    await saveProjects(next);

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.domain.reprobe',
      projectId,
      targetResourceId: hostname,
      metadata: {
        hostname,
        tunnelRuleEnsured,
        connectorRestarted,
        ingressEnsured,
        tunnelRuleError,
        connectorRestartError,
        ingressEnsureError,
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.domain.reprobe:', err));

    const result: CustomDomainReprobeResult = {
      hostname,
      tunnelRuleEnsured,
      tunnelRuleError,
      connectorRestarted,
      connectorRestartError,
      ingressEnsured,
      ingressEnsureError,
      status: 'pending',
      lastError: updatedEntry.lastError,
    };
    ctx.res.json(result);
  });

  // ─── Active HTTP probe of a custom domain ─────────────────────────────────
  // POST /api/projects/:projectId/domains/:hostname/probe
  //
  // Performs TWO real HTTP requests against the same backing Deployment via
  // different routing paths and reports what each layer returned. This is
  // the diagnostic to reach for when the static diagnose endpoint says
  // "everything looks right" but the user is still seeing HTTP 503 — it
  // tells you definitively whether the 503 is:
  //   - coming from the app itself (both reference + custom get 5xx)
  //   - CF edge caching a stale 5xx (reference ok, custom 5xx, cf-cache HIT)
  //   - CF Tunnel misrouting (reference ok, custom errors)
  //   - browser cache (both probes fine — user is seeing a stale 503)
  //
  // The two probes:
  //   1. REFERENCE — control-plane → `https://<slug>.<APPS_BASE_DOMAIN>/`.
  //      Routes through the platform-default CF Tunnel + operator's CF zone
  //      — completely independent of the user's CF account. If this works,
  //      the app + ingress-nginx + Service are definitely fine; any 5xx on
  //      the custom-domain probe is then isolated to the user's CF layer.
  //   2. CUSTOM DOMAIN — control-plane → `https://<hostname>/`. Same path
  //      real users take: user's CF zone → user's CF Tunnel → cloudflared →
  //      ingress-nginx → app.
  //
  // Why not bypass CF entirely with cluster DNS? Earlier version tried
  // `http://ingress-nginx-controller.ingress-nginx.svc.cluster.local` with
  // a `Host` header, but that only works when the control plane runs INSIDE
  // the cluster. Operators commonly run the control plane locally (dev
  // mode, troubleshooting), where cluster DNS isn't resolvable — the probe
  // would always fail with ENOTFOUND. The stable-URL probe works from
  // anywhere because it's just an HTTPS fetch to a public hostname.
  //
  // Both probes use `Cache-Control: no-cache` so CF doesn't serve a stale
  // cached response. Read-only at the platform layer (no mutations to DNS /
  // tunnel / k8s); safe to call repeatedly. PAT-gated to 'write' to keep
  // parity with the other domain-action endpoints (and because each probe
  // does cause CF edge requests that count against the zone's rate limits).
  api.post('/api/projects/:projectId/domains/:hostname/probe', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.projectId as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const hostnameRaw = decodeURIComponent(ctx.params.hostname as string);
    const ownZone = process.env.APPS_BASE_DOMAIN;
    const parsed = validateHostname(hostnameRaw, ownZone);
    if (!parsed.ok) {
      badRequest(ctx, parsed.message);
      return;
    }
    const hostname = parsed.hostname;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === projectId);
    if (!existing) {
      notFound(ctx, `project ${projectId} not found`);
      return;
    }
    const entry = (existing.customDomains ?? []).find((d) => d.hostname === hostname);
    if (!entry) {
      notFound(ctx, `domain ${hostname} not attached to project ${projectId}`);
      return;
    }

    // Stable URL — `<slug>.<APPS_BASE_DOMAIN>`. This is the project's
    // platform-stable URL that always routes through the operator's CF
    // account + platform-default tunnel. If APPS_BASE_DOMAIN is unset the
    // reference probe can't run; we surface that in the probe result so
    // the UI can explain why the comparison isn't conclusive.
    const appsBase = process.env.APPS_BASE_DOMAIN;
    const stableUrl = existing.slug && appsBase
      ? `https://${existing.slug}.${appsBase}/`
      : null;

    const [referenceResult, customResult] = await Promise.all([
      stableUrl ? referenceProbe(stableUrl) : Promise.resolve({
        status: null,
        durationMs: 0,
        error: 'APPS_BASE_DOMAIN not configured — reference probe cannot run',
      }),
      customDomainProbe(hostname),
    ]);

    // Verdict logic — combine reference + custom status to point at the
    // failing layer. Order matters: check the app first (both probes
    // returning the same failure class means it's not a routing problem),
    // then CF cache (reference ok + custom 5xx + cf-cache HIT), then CF
    // edge / tunnel misroute.
    const refStatus = referenceResult.status;
    const custStatus = customResult.status;
    const refErr = referenceResult.error;
    const custErr = customResult.error;
    let verdict: CustomDomainProbe['verdict'];
    if (refErr && custErr) {
      // Reference errored entirely — operator tunnel down or APPS_BASE_DOMAIN
      // not set. Custom also erred, so we can't isolate anything.
      verdict = 'reference-unreachable';
    } else if (refStatus !== null && custStatus !== null && refStatus >= 500 && custStatus >= 500) {
      // Both layers got 5xx via independent CF paths — the app itself is
      // returning 5xx (most telling when reference is 5xx; that path is
      // known-good at the CF layer).
      verdict = 'app-returning-5xx';
    } else if (refStatus !== null && custStatus !== null && refStatus >= 400 && refStatus < 500 && custStatus >= 400 && custStatus < 500) {
      // Both layers got 4xx — app is rejecting the request on both paths.
      verdict = 'app-returning-4xx';
    } else if (refStatus !== null && refStatus < 400 && custStatus !== null && custStatus >= 500) {
      // App is fine (reference ok), user's CF returned 5xx. If cf-cache HIT,
      // it's a cached 5xx from an earlier failure — purge cache. Otherwise
      // it's a live CF edge / tunnel issue on the user's CF side.
      verdict = customResult.cfCacheStatus?.toUpperCase() === 'HIT'
        ? 'cf-cached-5xx'
        : 'cf-edge-error';
    } else if (refStatus !== null && refStatus < 400 && custErr) {
      // App reachable via reference but custom-domain request failed entirely
      // — user's CF Tunnel not routing (DNS, connector, tunnel config).
      verdict = 'cf-tunnel-misroute';
    } else if (refStatus !== null && refStatus < 400 && custStatus !== null && custStatus < 400) {
      // Both probes fine — site is reachable. If the user is still seeing
      // 503 in their browser, it's a browser cache or transient issue.
      verdict = 'both-ok';
    } else if (custErr && (refStatus === null || refStatus < 400)) {
      // Custom errored, reference didn't fail catastrophically. Covers the
      // mixed case (e.g. reference returned a 200 but custom timed out).
      verdict = 'custom-only-error';
    } else {
      verdict = 'unknown';
    }

    const probe: CustomDomainProbe = {
      hostname,
      probedAt: new Date().toISOString(),
      reference: {
        status: refStatus,
        durationMs: referenceResult.durationMs,
        error: refErr,
        target: stableUrl ?? '(APPS_BASE_DOMAIN not configured)',
      },
      customDomain: {
        status: custStatus,
        durationMs: customResult.durationMs,
        error: custErr,
        cfCacheStatus: customResult.cfCacheStatus,
        cfRay: customResult.cfRay,
      },
      verdict,
    };
    ctx.res.json(probe);
  });
}

/**
 * Reference HTTP probe — control-plane → project's stable URL
 * (`https://<slug>.<APPS_BASE_DOMAIN>/`). Routes through the platform-default
 * CF Tunnel + operator's CF zone — completely independent of the user's CF
 * account. If this returns 2xx/3xx, the app + ingress-nginx + Service are
 * definitely fine; any 5xx on the custom-domain probe is then isolated to
 * the user's CF layer (edge, tunnel, or cache).
 *
 * Uses global fetch() — no special headers needed, this is just a normal
 * HTTPS GET to a public hostname. Works from anywhere (in-cluster pod,
 * operator's laptop, CI runner) because the stable URL is publicly
 * resolvable + CF-proxied on the operator's zone.
 *
 * `redirect: 'manual'` so we don't follow — apps commonly redirect `/` to
 * `/login`; the redirect itself is a 2xx/3xx signal that routing is fine.
 */
async function referenceProbe(stableUrl: string): Promise<{
  status: number | null;
  durationMs: number;
  error: string | null;
}> {
  const start = Date.now();
  try {
    const res = await fetch(stableUrl, {
      method: 'GET',
      headers: { 'Cache-Control': 'no-cache' },
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });
    return {
      status: res.status,
      durationMs: Date.now() - start,
      error: null,
    };
  } catch (err) {
    return {
      status: null,
      durationMs: Date.now() - start,
      error: (err as Error).message.slice(0, 200),
    };
  }
}

/**
 * Custom-domain HTTP probe — control-plane → `https://<hostname>/`. Same
 * path real users take: user's CF zone → user's CF Tunnel → cloudflared →
 * ingress-nginx → app. Captures `cf-cache-status` + `cf-ray` headers so the
 * caller can distinguish CF-cached 5xx from a live edge error, and report
 * the Ray ID to CF support if needed.
 *
 * Uses global fetch() (Node 18+ undici) so we get TLS + redirect handling
 * for free. `redirect: 'manual'` so we don't follow (apps commonly
 * redirect `/` to `/login`; the redirect itself is a 2xx/3xx signal that
 * routing is fine).
 */
async function customDomainProbe(hostname: string): Promise<{
  status: number | null;
  durationMs: number;
  error: string | null;
  cfCacheStatus: string | null;
  cfRay: string | null;
}> {
  const start = Date.now();
  try {
    const res = await fetch(`https://${hostname}/`, {
      method: 'GET',
      headers: { 'Cache-Control': 'no-cache' },
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });
    return {
      status: res.status,
      durationMs: Date.now() - start,
      error: null,
      cfCacheStatus: res.headers.get('cf-cachestatus'),
      cfRay: res.headers.get('cf-ray'),
    };
  } catch (err) {
    return {
      status: null,
      durationMs: Date.now() - start,
      error: (err as Error).message.slice(0, 200),
      cfCacheStatus: null,
      cfRay: null,
    };
  }
}
