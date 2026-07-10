import type { Project, ResourceUsage, User } from '@web-deploy/shared-types';
import { cfGraphqlCall } from '../cloudflare/tunnel.ts';
import {
  getPlatformCfToken,
  getPlatformZoneName,
  isCloudflareDnsConfigured,
  projectStableHost,
  resolvePlatformZoneId,
} from '../cloudflare/dns.ts';
import { listProjects } from '../db/projects.ts';
import { listUsers, patchUser } from '../db/users.ts';

/**
 * Per-user network egress meter — sums Cloudflare Zone Analytics egress
 * across all the user's projects and persists the running total on
 * `user.resourceUsage`.
 *
 * WHY: monthly network is a metered quota (the only one that needs an
 * external source — memory/CPU/disk all come from local DB). Each project's
 * hostnames live on the platform CF zone; CF's GraphQL Zone Analytics API
 * (`httpRequestsAdaptiveGroups`, filtered by `clientRequestHTTPHost`) is the
 * source of truth for "how many bytes did these hostnames push this month".
 * We poll hourly because (a) CF Analytics is eventually-consistent on the
 * order of minutes, and (b) the deploy-time gate reads the cached value —
 * we want it fresh enough to reject a deploy that just blew past the cap.
 *
 * TOKEN SCOPE — REQUIRED: the platform `CF_API_TOKEN` must carry
 * `com.cloudflare.api.account.zone.analytics.read` for the zone. A token
 * scoped only to DNS:Edit + Tunnel:Edit gets a GraphQL auth error on every
 * query (host queries fail silently → Network section stays hidden on the
 * project Usage page, and the user-level meter shows 0). Operator adds the
 * scope once in the CF dashboard ("Zone > Analytics > Read"); no code
 * change needed. See HOST_EGRESS_QUERY below for the exact permission name.
 *
 * MODEL: cumulative-since-anchor + sum-across-projects. For each of the
 * user's projects we sum egress across that project's platform-zone
 * hostnames since `networkMonthAnchor` (`fetchProjectEgress`), then sum
 * across projects. This keeps the user total = Σ project totals by
 * construction — the `/settings/usage` number reconciles with the per-
 * project numbers on each project's Usage tab. (Earlier this module queried
 * per-account CF Tunnel Analytics; that couldn't attribute traffic per
 * project, missed platform-default projects, and required each user's CF
 * token to carry Analytics scope — Zone Analytics fixes all three.)
 *
 * ERROR HANDLING: per-user, per-project, per-host isolation. One failed
 * query (bad host, transient CF error) logs + counts as 0 so the rest of
 * the sum still lands. A whole user failing logs + moves on to the next.
 *
 * ATTRIBUTION: a project consumes its OWNER's network quota regardless of
 * who deployed — matches how memory/CPU/disk attribute. Platform-default-
 * tunneled projects ARE counted (their stable URL `<slug>.<zone>` is on the
 * platform zone, queryable with the platform token). Custom domains on a
 * user's OWN CF zone are NOT counted — the platform token can't query other
 * zones (same limitation surfaced on each project's Usage tab).
 */

// CF Analytics dataset for cloudflared tunnels. Sums `egressBits` across
// every connector on the account — CF exposes no tunnelId dimension here
// (only deviceID/connector ID), so we attribute the WHOLE account's egress
// to that account's owner. That matches our data model: each user owns
// their CF account end-to-end, so all traffic on it is theirs. (If a user
// ever shares a CF account across multiple web-deploy tunnels, this will
// double-count — acceptable limitation, surfaced in plan "Known limitations".)
//
// Field name + shape verified via introspection against CF's GraphQL schema
// (AccountCloudflareTunnelsAnalyticsAdaptiveGroups → sum.egressBits, bits).
// `egressBits` = edge→client bytes (what CF bills on); the dataset returns
// BITS so we divide by 8 to store bytes — keeps the rest of the system in
// byte units. If CF renames anything, the query throws and the per-account
// catch surfaces it in logs without crashing the loop.
//
// Token scope: the query needs "Cloudflare Tunnel → Read" analytics scope
// on the API token. A token scoped only to Tunnel:Edit gets back
// `not authorized for that account` — see plan "Token scopes" note.
const TUNNEL_EGRESS_QUERY = `
  query TunnelEgress($accountTag: String!, $since: Date!, $until: Date!) {
    viewer {
      accounts(filter: { accountTag: $accountTag }) {
        cloudflareTunnelsAnalyticsAdaptiveGroups(
          limit: 10000
          filter: { date_geq: $since, date_leq: $until }
        ) {
          sum { egressBits }
        }
      }
    }
  }
`;

interface TunnelEgressData {
  viewer?: {
    accounts?: Array<{
      cloudflareTunnelsAnalyticsAdaptiveGroups?: Array<{
        sum?: { egressBits?: number } | null;
      } | null> | null;
    } | null> | null;
  };
}

/**
 * Bytes pushed OUT through one tunnel's account since `sinceISO` (inclusive),
 * summed. The `tunnelId` arg is kept for API stability but unused — see the
 * query comment above for why (no tunnelId dimension exists; we attribute
 * whole-account egress).
 *
 * `untilISO` defaults to today so the query covers the full window from the
 * month anchor to now. CF Analytics groups by day, so we pass dates (not
 * timestamps) — day-level granularity is the best the dataset offers, which
 * means a few hours of egress at the start of today aren't in the result
 * until CF's daily aggregation lands (typically within an hour or two of
 * UTC midnight).
 *
 * Returns 0 if the account has no data in the window (never deployed, or
 * the window just rolled over and CF hasn't aggregated yet). Distinguishes
 * "no rows" from "error" by returning 0 for empty results and throwing
 * for everything else — callers wrap the throw.
 */
export async function fetchTunnelEgress(
  apiToken: string,
  accountId: string,
  _tunnelId: string,
  sinceISO: string,
  untilISO: string = new Date().toISOString().slice(0, 10)
): Promise<number> {
  // CF GraphQL `Date` scalars are YYYY-MM-DD. The month anchor is stored as
  // a full ISO timestamp; we truncate to the day so the filter lines up.
  // (Day-precision also means the very first tick of the month starts
  // counting from the 1st, which is what we want for billing-style resets.)
  const since = sinceISO.slice(0, 10);
  const data = await cfGraphqlCall<TunnelEgressData>(apiToken, TUNNEL_EGRESS_QUERY, {
    accountTag: accountId,
    since,
    until: untilISO,
  });
  const groups = data.viewer?.accounts?.[0]?.cloudflareTunnelsAnalyticsAdaptiveGroups ?? [];
  // CF returns `[{ sum: { egressBits: 123 } }]` if data exists, or `[]`
  // for a tunnel with no traffic in window. Empty → 0.
  if (groups.length === 0) return 0;
  // Sum defensively: a partial resolver (data partially aggregated) could
  // yield a null `sum`. Treat missing as 0. Bits → bytes (÷8, rounded down
  // — fractional bytes aren't a thing, and we prefer undercounting to
  // overcounting on a metered quota).
  const bits = groups.reduce(
    (acc, g) => acc + (g?.sum?.egressBits ?? 0),
    0
  );
  return Math.floor(bits / 8);
}

// ─── Per-project egress (zone-scoped, hostname-filtered) ─────────────────────

//
// Where the tunnel query above answers "how much did the whole account
// egress this month" (for the user-level meter), this query answers "how
// much did THIS PROJECT's hostnames egress" — needed for the project Usage
// tab AND the user-level meter (both pages now share this data source so
// `user total = Σ project totals` by construction).
//
//   - Dataset: `httpRequestsAdaptiveGroups` (zone-scoped, hostname-filterable).
//     IMPORTANT: the `httpRequests1dGroups` dataset CANNOT be used here — it
//     has only date-based filter fields (`ZoneHttpRequests1dGroupsFilter` has
//     10 fields, all date_*). Verified via CF GraphQL schema introspection:
//     `clientRequestHTTPHost` exists ONLY on the `*AdaptiveGroups` filter
//     input objects. The hostname field name is `clientRequestHTTPHost`
//     (NO "Name" suffix) — `clientRequestHTTPHostName` is rejected.
//   - Scope: a `zoneTag` (not `accountTag`). Resolved from the platform's
//     `CLOUDFLARE_ZONE_ID`/`CLOUDFLARE_ZONE_NAME` via `dns.ts`.
//   - Hostname filter: `clientRequestHTTPHost` is exact-match on this
//     dataset (no `_in` array variant), so we fan out one query per
//     hostname and sum client-side. A project has ~1–5 hostnames (stable
//     URL + active custom domains), so fan-out is trivial.
//   - Metric: `edgeResponseBytes` — bytes CF's edge sent to the client
//     (matches the tunnel `egressBits` semantics). NOTE: already in BYTES
//     here, unlike `egressBits` which is bits — so NO ÷8.
//
// TOKEN SCOPE — REQUIRED. The platform `CF_API_TOKEN` must carry the
// `com.cloudflare.api.account.zone.analytics.read` permission for the zone.
// Confirmed via live CF error: a token scoped only to DNS:Edit + Tunnel:Edit
// returns:
//   "actor '...' does not have permission
//    'com.cloudflare.api.account.zone.analytics.read' for zone <zoneTag>"
// In the CF dashboard "Create Custom Token" flow this is the "Zone >
// Analytics" permission set to "Read". When the scope is missing, EVERY
// host query fails — caught per-host so the rest still sum (here: 0), and
// the project Usage page hides the Network section. Operator adds the
// scope once at deploy time, no code change needed.
const HOST_EGRESS_QUERY = `
  query HostEgress($zoneTag: String!, $since: Date!, $until: Date!, $host: String!) {
    viewer {
      zones(filter: { zoneTag: $zoneTag }) {
        httpRequestsAdaptiveGroups(
          limit: 10000
          filter: { date_geq: $since, date_leq: $until, clientRequestHTTPHost: $host }
        ) {
          sum { edgeResponseBytes }
        }
      }
    }
  }
`;

interface HostEgressData {
  viewer?: {
    zones?: Array<{
      httpRequestsAdaptiveGroups?: Array<{
        sum?: { edgeResponseBytes?: number } | null;
      } | null> | null;
    } | null> | null;
  };
}

/**
 * Bytes CF's edge sent out to clients across ALL of `hostnames` since
 * `sinceISO` (inclusive), summed.
 *
 * Per-host fan-out (see the query comment above for why). Each host query is
 * isolated: one host failing (auth scope gap, transient 500) logs + counts
 * as 0 so the rest still sum — same isolation discipline as
 * `refreshUserNetworkUsage`. The hostname (never the token) is in the log.
 *
 * Returns 0 for an empty hostname list (short-circuit) or when no host has
 * traffic in the window. Throws if the platform CF token isn't configured,
 * OR if EVERY host query fails (all-failure = systemic issue like missing
 * Zone Analytics scope, not "no traffic" — surfacing the error lets callers
 * hide the section rather than render a misleading 0). A single host out of
 * many failing still contributes 0; only the all-failed case throws.
 *
 * `untilISO` defaults to today (YYYY-MM-DD), matching `fetchTunnelEgress`.
 */
export async function fetchProjectEgress(
  hostnames: string[],
  sinceISO: string,
  untilISO: string = new Date().toISOString().slice(0, 10)
): Promise<number> {
  if (hostnames.length === 0) return 0;
  const apiToken = getPlatformCfToken();
  if (!apiToken) {
    throw new Error('fetchProjectEgress: platform CF token not configured.');
  }
  const zoneTag = await resolvePlatformZoneId();
  const since = sinceISO.slice(0, 10);

  // Fan out one query per host. Per-host try/catch so a single auth failure
  // (token lacks scope for this zone, transient CF error) doesn't poison the
  // whole sum — the rest still contribute. Track the last error so we can
  // re-throw if EVERY host fails (all-failed is a systemic issue, not data).
  let lastError: Error | null = null;
  let failedCount = 0;
  const perHost = await Promise.all(
    hostnames.map(async (host) => {
      try {
        const data = await cfGraphqlCall<HostEgressData>(apiToken, HOST_EGRESS_QUERY, {
          zoneTag,
          since,
          until: untilISO,
          host,
        });
        const groups = data.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups ?? [];
        // Empty groups (no traffic for this host in window) → contributes 0.
        return groups.reduce((acc, g) => acc + (g?.sum?.edgeResponseBytes ?? 0), 0);
      } catch (err) {
        failedCount++;
        lastError = err instanceof Error ? err : new Error(String(err));
        console.error(
          `[network-meter] per-project egress query failed for host ${host}:`,
          err instanceof Error ? err.message : err
        );
        return 0;
      }
    })
  );
  // Every host failed → systemic issue (common: token missing Zone Analytics
  // scope). Throw the last error so the caller's try/catch leaves the field
  // undefined and the page hides the Network section — better than showing
  // a misleading "0 B used" when the truth is "we can't tell."
  if (failedCount === hostnames.length && lastError) {
    throw lastError;
  }
  return perHost.reduce((acc, n) => acc + n, 0);
}

/**
 * Resolve the hostnames whose platform-zone egress counts toward `project`'s
 * network total. Returns:
 *
 *   - The project-stable URL `<slug>.<CF_ZONE_NAME>` (always on the platform
 *     zone — this is the primary traffic source).
 *   - Each `customDomain` whose hostname lives on the platform zone (matches
 *     `CF_ZONE_NAME` exactly OR ends with `.<CF_ZONE_NAME>`), filtered to
 *     `status === 'active'` (pending/failed domains aren't routed yet).
 *
 * Returns `[]` when CF isn't configured, the project has no slug, or the
 * zone name is unset — callers short-circuit cleanly in that case.
 *
 * Shared between `computeProjectUsage` (project Usage page, on-demand) and
 * `refreshUserNetworkUsage` (user-level meter, hourly background) so BOTH
 * pages attribute a project's egress identically. That keeps the user total
 * = Σ project totals by construction.
 */
export function resolveProjectEgressHosts(project: Project): string[] {
  if (!isCloudflareDnsConfigured() || !project.slug) return [];
  const zoneName = getPlatformZoneName();
  let hosts: string[];
  try {
    hosts = [projectStableHost(project.slug)];
  } catch {
    // projectStableHost throws if CF_ZONE_NAME is unset — possible when only
    // CLOUDFLARE_ZONE_ID is configured. Treat as "no queryable hosts."
    return [];
  }
  if (zoneName) {
    for (const cd of project.customDomains ?? []) {
      if (cd.status !== 'active') continue;
      if (cd.hostname === zoneName || cd.hostname.endsWith(`.${zoneName}`)) {
        hosts.push(cd.hostname);
      }
    }
  }
  return hosts;
}

/**
 * Refresh one user's network counter by summing CF Zone Analytics egress
 * across ALL the user's projects.
 *
 * Same data source as each project's Usage page (`fetchProjectEgress` on the
 * project's hostnames), so the user total = Σ project totals by construction
 * — the two pages reconcile. This replaced the earlier per-account CF Tunnel
 * Analytics query, which (a) couldn't attribute traffic to projects,
 * (b) missed platform-default-tunneled projects entirely, and (c) required
 * each user's CF token to carry Tunnel Analytics scope (frequently missing).
 *
 * Iterates the user's projects, resolves each project's platform-zone
 * hostnames via `resolveProjectEgressHosts`, queries egress since the month
 * anchor, and sums. Writes the sum back via `patchUser`. The month anchor
 * itself isn't touched here — `readNetworkUsage` handles the lazy rollover
 * on read, and a separate write here would race with it.
 *
 * No-op for users with no usage record (boot migration seeds one). Also
 * no-op when CF Zone Analytics isn't configured (no zone to query — returns
 * early so dev environments skip the loop cleanly). Users with zero projects
 * still get a 0 written so the meter doesn't show stale data.
 *
 * Per-project isolation: one project's query failing (bad host, transient CF
 * error) logs + contributes 0 so the rest still sum.
 */
export async function refreshUserNetworkUsage(user: User): Promise<void> {
  const usage = user.resourceUsage;
  if (!usage) return; // Boot migration should have seeded; nothing to write to.
  if (!isCloudflareDnsConfigured()) return; // No zone to query (dev env).

  // Resolve this user's projects once. Ownership attribution matches the
  // rest of the platform: a project consumes its OWNER's network, not the
  // collaborator who happened to deploy.
  const allProjects = await listProjects();
  const userProjects = allProjects.filter((p) => p.ownerId === user.id);

  let total = 0;
  for (const project of userProjects) {
    try {
      const hosts = resolveProjectEgressHosts(project);
      if (hosts.length === 0) continue; // No queryable hostnames for this project.
      total += await fetchProjectEgress(hosts, usage.networkMonthAnchor);
    } catch (err) {
      // One project failing (bad host, transient CF 500) shouldn't poison
      // the sum. Log with the project id so the operator can see which
      // project needs attention.
      console.error(
        `[network-meter] project egress failed for user ${user.id} project ${project.id}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  // Only write if the value actually moved. The hour-by-hour CF aggregation
  // is sticky enough that most ticks the number won't change — skipping the
  // patchUser call avoids a needless DB write per user per hour.
  if (total === usage.networkBytesThisMonth) return;

  const next: ResourceUsage = {
    networkBytesThisMonth: total,
    networkMonthAnchor: usage.networkMonthAnchor,
    networkLastRefreshedAt: new Date().toISOString(),
  };
  try {
    await patchUser(user.id, { resourceUsage: next });
  } catch (err) {
    // Don't let a DB write failure crash the loop either.
    console.error(
      `[network-meter] failed to persist network usage for user ${user.id}:`,
      err instanceof Error ? err.message : err
    );
  }
}

/**
 * Refresh every user's network counter. Called by `startNetworkMeter` on
 * each hourly tick. Per-user isolation: one user's failure logs and moves
 * on to the next. Sequential (not parallel) to keep CF API load bounded —
 * each user contributes ~`Σ_projects × hostnames` GraphQL queries per tick
 * (typically a handful per user), and adding fan-out across the whole user
 * fleet would spike CF load once an hour for no real latency benefit.
 */
export async function refreshAllUsersNetworkUsage(): Promise<void> {
  const startedAt = Date.now();
  let users = 0;
  let ok = 0;
  try {
    const list = await listUsers();
    users = list.length;
    for (const user of list) {
      try {
        await refreshUserNetworkUsage(user);
        ok += 1;
      } catch (err) {
        // refreshUserNetworkUsage already catches its own errors, but a
        // defensive outer catch ensures the loop survives anything we
        // didn't anticipate.
        console.error(
          `[network-meter] unexpected error refreshing user ${user.id}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  } catch (err) {
    console.error(
      '[network-meter] refreshAllUsersNetworkUsage top-level failure:',
      err instanceof Error ? err.message : err
    );
    return;
  }
  const elapsed = Date.now() - startedAt;
  console.log(
    `[network-meter] refresh complete: ${ok}/${users} user(s) updated in ${elapsed}ms`
  );
}

/**
 * Boot hook. Starts the hourly refresh loop AND fires one immediate tick so
 * freshly-restarted control-planes don't have to wait an hour for their
 * first up-to-date network numbers.
 *
 * Idempotent-ish: calling twice will spawn two intervals. The server boots
 * once per process so that's not a real concern, but the function is shaped
 * to make "did I already start it?" easy to check later (returns the handle).
 *
 * Interval choice (60 min): CF Analytics aggregation latency is on the order
 * of minutes, so polling faster than ~5 min is wasteful. 60 min keeps the
 * meter's CF API footprint low (1 query/account/hour) while still keeping
 * the cached counter fresh enough that the deploy-time gate's reject kicks
 * in within an hour of crossing the cap. Tightening to 15 min is fine if
 * the operator wants faster feedback — change here, no other wiring.
 */
export function startNetworkMeter(): NodeJS.Timeout {
  // Fire one tick immediately so we don't sit on stale numbers for up to
  // an hour after a restart. `void` + `.catch` — the interval kicks off
  // regardless of how this first run goes.
  void refreshAllUsersNetworkUsage().catch((err) => {
    console.error(
      '[network-meter] initial refresh failed:',
      err instanceof Error ? err.message : err
    );
  });
  const handle = setInterval(() => {
    void refreshAllUsersNetworkUsage().catch((err) => {
      console.error(
        '[network-meter] scheduled refresh failed:',
        err instanceof Error ? err.message : err
      );
    });
  }, 60 * 60 * 1000);
  // Don't keep the event loop alive solely for the meter — lets the process
  // exit cleanly when the HTTP server is shut down.
  handle.unref();
  console.log('[network-meter] started — hourly CF Analytics refresh');
  return handle;
}
