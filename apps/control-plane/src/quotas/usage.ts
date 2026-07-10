import type {
  Project,
  ProjectUsageDeployment,
  ProjectUsageResponse,
  ResourceLimits,
  ResourceUsage,
  User,
} from '@web-deploy/shared-types';
import { RUNTIME_RESOURCE_LIMITS, RUNTIME_PROJECT_LIMITS } from './defaults.ts';
import { fetchProjectEgress, resolveProjectEgressHosts } from './network-meter.ts';
import { getProjectRepositorySizeBytes } from '@web-deploy/build-orchestrator';
import { listAppPodMetrics } from '@web-deploy/k8s-client';
import { getUser, patchUser } from '../db/users.ts';
import { listProjects } from '../db/projects.ts';
import { listDeployments, listDeploymentsByProject } from '../db/deployments.ts';

/**
 * Resource-usage helpers for the per-user quota system.
 *
 * Two flavors of usage live here:
 *
 *   - **Live (computed)** — memory, CPU, deployment count. Derived on demand
 *     from the user's running deployment records. Nothing to persist; the
 *     numbers are a snapshot of whatever's in the deployments DB right now.
 *   - **Persistent (accumulator)** — network. CF Analytics returns a cumulative
 *     total since the month anchor, which we persist on the user record and
 *     refresh hourly via `network-meter.ts`. Memory/CPU/disk would be pointless
 *     to persist — they change on every deploy/teardown.
 *
 * See `check.ts` for the deploy-time gate that consumes these helpers, and
 * `shared-types/ResourceLimits` for the limit model.
 *
 * Memory/CPU/disk are computed live here; network is persisted here and
 * refreshed by `network-meter.ts` (hourly CF Analytics poll started from
 * `server.ts`).
 */

/**
 * Enforce the invariant: per-deploy cap = aggregate max. Applied on every
 * read so old stored overrides (which carried independent per-deploy values)
 * get normalized to the new model. See `./defaults.ts` docstring.
 */
function normalizePerDeploy(limits: ResourceLimits): ResourceLimits {
  return {
    ...limits,
    perDeployMemoryMi: limits.maxMemoryMi,
    perDeployCpuM: limits.maxCpuM,
  };
}

/**
 * Resolve the effective limits for a user. Admin override if present,
 * otherwise the platform default. Single source of truth — every callsite
 * (check, usage endpoint, UI) must go through this so the defaulting rule
 * never drifts. Per-deploy caps are always aliased to the aggregate maxes.
 */
export function getEffectiveLimits(user: User): ResourceLimits {
  return normalizePerDeploy(user.resourceLimits ?? RUNTIME_RESOURCE_LIMITS);
}

/**
 * Resolve the effective limits for a PROJECT. Three-tier defaulting:
 *
 *   1. `project.resourceLimits`   (per-project admin override)
 *   2. `user.resourceLimits`      (per-user admin override, set on /users)
 *   3. `RUNTIME_PROJECT_LIMITS`   (env-configurable; defaults: 1 GiB disk)
 *
 * Tier 2 still applies: when an admin has explicitly sized the owner, new
 * projects inherit those limits. The split between tier 3 and the user-level
 * `RUNTIME_RESOURCE_LIMITS` only matters when NO override exists at either
 * level — projects bottom out at the project default, users bottom out at
 * the user default (shown on `/settings/usage`). Both bottom tiers are
 * overridable via `QUOTA_DEFAULT_*` env vars (see `./defaults.ts`).
 *
 * Every project-scoped callsite (deploy gate, manifest sizing, project Usage
 * page, project Usage endpoint) MUST go through this helper — never read
 * `project.resourceLimits` directly. Defaulting lives in one place so the
 * rule never drifts between gate and UI.
 *
 * The user arg is the project owner (callers resolve owner via project.ownerId
 * and pass through). Collaborators deploying to someone else's project get
 * gated by the owner's effective project limits — same ownership model as the
 * rest of the platform.
 */
export function getEffectiveProjectLimits(
  project: Project,
  user: User
): ResourceLimits {
  return normalizePerDeploy(
    project.resourceLimits ?? user.resourceLimits ?? RUNTIME_PROJECT_LIMITS
  );
}

/**
 * Sum of `perDeployMemoryMi` across the user's running/inflight deployments,
 * aggregated across ALL their projects.
 *
 * **Project-aware.** Each project has its own effective per-deploy cap
 * (`getEffectiveProjectLimits`, three-tier: project override → owner override
 * → platform default). We iterate the user's projects, multiply each
 * project's running-deploy count by that project's per-deploy cap, and sum.
 * This keeps the user-level meter consistent with the gate (which is
 * per-project) — before this, using a single user-level cap over-counted
 * because it ignored project-scoped overrides.
 *
 * Usage attribution is by project ownership: a deploy consumes the OWNER's
 * quota. Collaborators deploying to someone else's project spend the owner's
 * quota — same model as the rest of the platform.
 *
 * "Running" = any status with a live (or imminent) pod: `queued`, `building`,
 * `deploying`, `ready`. `failed`/`destroyed` deploys have no pod and don't
 * count.
 */
export async function computeMemoryUsage(userId: string): Promise<number> {
  const user = await getUser(userId);
  if (!user) return 0;
  const projects = await listProjects();
  const userProjects = projects.filter((p) => p.ownerId === userId);
  let total = 0;
  for (const project of userProjects) {
    const limits = getEffectiveProjectLimits(project, user);
    const count = await countProjectRunningDeploys(project.id);
    // per-deploy cap may be null (= unlimited) — null contributes 0 to the
    // "allocated" sum because there's no specific ceiling to count against.
    // The actual-usage snapshot (metrics-server) is what matters for unlimited
    // deploys; "allocated" is informational only.
    total += count * (limits.perDeployMemoryMi ?? 0);
  }
  return total;
}

/** Same as `computeMemoryUsage` but for CPU (millicores), project-aware. */
export async function computeCpuUsage(userId: string): Promise<number> {
  const user = await getUser(userId);
  if (!user) return 0;
  const projects = await listProjects();
  const userProjects = projects.filter((p) => p.ownerId === userId);
  let total = 0;
  for (const project of userProjects) {
    const limits = getEffectiveProjectLimits(project, user);
    const count = await countProjectRunningDeploys(project.id);
    total += count * (limits.perDeployCpuM ?? 0);
  }
  return total;
}

/**
 * Count of the user's deployments in a live-pod status. Used both for the
 * `maxDeployments` check (directly) and to size memory/CPU usage (multiplied
 * by the per-deploy cap). See `computeMemoryUsage` for status semantics.
 */
export async function countRunningDeploys(userId: string): Promise<number> {
  // Resolve the user's project IDs first — deployments are keyed by project,
  // not by user, so we need the project ownership join.
  const projects = await listProjects();
  const userProjectIds = new Set(
    projects.filter((p) => p.ownerId === userId).map((p) => p.id)
  );
  if (userProjectIds.size === 0) return 0;
  const all = await listDeployments();
  return all.filter(
    (d) =>
      userProjectIds.has(d.projectId) &&
      (d.status === 'ready' ||
        d.status === 'building' ||
        d.status === 'deploying' ||
        d.status === 'queued')
  ).length;
}

// ─── Network ───────────────────────────────────────────────────────────────

/**
 * Read the user's network usage with lazy monthly reset.
 *
 * If the current calendar month has rolled past `networkMonthAnchor`, the
 * counter resets to 0 and the anchor advances to the start of the current
 * month. The reset is persisted immediately (best-effort) — if the patch
 * fails we still return the in-memory rolled value so the caller isn't
 * blocked; the next successful write picks it up.
 *
 * Returns `{ bytes, monthAnchor }` with the post-reset values. The bytes
 * themselves are persisted by `network-meter.ts` (hourly CF Analytics poll);
 * this function just reads them and applies the rollover if needed.
 */
export async function readNetworkUsage(
  user: User
): Promise<{ bytes: number; monthAnchor: string }> {
  const usage = user.resourceUsage;
  if (!usage) {
    // Defensive: the boot migration seeds `resourceUsage` for every user, so
    // we shouldn't hit this path in practice. Treat as zero with a fresh
    // anchor so the gate never rejects on a missing field — worst case is
    // the user's first month is unmetered until the next meter tick lands.
    return { bytes: 0, monthAnchor: new Date().toISOString() };
  }

  const now = new Date();
  const anchor = new Date(usage.networkMonthAnchor);
  // Reset when the anchor's month is strictly before today's month. (Same
  // calendar month → no reset. Next month → reset to 1st-of-this-month.)
  const rolledOver =
    now.getFullYear() > anchor.getFullYear() ||
    (now.getFullYear() === anchor.getFullYear() &&
      now.getMonth() > anchor.getMonth());

  if (!rolledOver) {
    return { bytes: usage.networkBytesThisMonth, monthAnchor: usage.networkMonthAnchor };
  }

  // Advance the anchor to the start of the current month and zero the counter.
  const nextAnchor = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const nextUsage: ResourceUsage = {
    networkBytesThisMonth: 0,
    networkMonthAnchor: nextAnchor,
    networkLastRefreshedAt: usage.networkLastRefreshedAt,
  };
  try {
    await patchUser(user.id, { resourceUsage: nextUsage });
  } catch (err) {
    // Don't block the read on a write failure — surface the rolled value and
    // let the next successful caller persist it.
    console.error('[quotas] failed to persist network monthly reset:', err);
  }
  return { bytes: 0, monthAnchor: nextAnchor };
}

// ─── Disk ──────────────────────────────────────────────────────────────────

/**
 * Total image storage across all the user's projects, in GiB.
 *
 * Disk = sum of Harbor repository sizes for every project owned by `userId`
 * (same ownership attribution as memory/CPU: a collaborator deploying to
 * someone else's project spends the OWNER's disk). The Harbor helper fetches
 * the project's artifacts and sums `size` (deduped by digest), so this number
 * reflects what Harbor's GC would reclaim if the user tore everything down.
 *
 * Best-effort per project: if one Harbor call fails (network blip, transient
 * 500), we log + skip that project rather than rejecting the whole sum. A
 * disk read should never block deploys — the gate calls this on the hot path,
 * and a flaky Harbor shouldn't lock users out. The meter on `/settings/usage`
 * will underreport by that project's bytes until the next refresh; acceptable.
 *
 * Returns GiB rounded up to 3 decimals — fine-grained enough to see a 10 MiB
 * deploy move the needle, coarse enough that float noise doesn't make the
 * meter jitter.
 */
export async function computeDiskUsageGi(userId: string): Promise<number> {
  const projects = await listProjects();
  const userProjects = projects.filter((p) => p.ownerId === userId);
  if (userProjects.length === 0) return 0;
  let totalBytes = 0;
  await Promise.all(
    userProjects.map(async (p) => {
      try {
        totalBytes += await getProjectRepositorySizeBytes(p.id);
      } catch (err) {
        // Skip the failing project; the rest of the sum is still useful.
        // Don't rethrow — see the docstring on why disk reads are best-effort.
        console.error(
          `[quotas] disk-usage: Harbor query failed for project ${p.id}, skipping:`,
          err
        );
      }
    })
  );
  // Round up to 3 decimals so a single 1 MiB image doesn't render as 0.000 GiB.
  return Math.ceil((totalBytes / 1024 ** 3) * 1000) / 1000;
}

// ─── Project-scoped usage (for /projects/:id/usage) ─────────────────────────

const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';

/**
 * Deployment statuses that have a live (or imminent) pod. Mirrors the set
 * used by `countRunningDeploys` above so the project page's "running" count
 * matches the user page's aggregate. Failed/destroyed deploys have no pod
 * and contribute 0 to allocated/actual sums.
 */
const LIVE_STATUSES = new Set(['queued', 'building', 'deploying', 'ready']);

/**
 * Compute everything the project Usage tab needs in one call.
 *
 *   - `diskGi` from Harbor's per-project repository size (best-effort: a
 *     flaky Harbor returns 0 instead of 500-ing the page)
 *   - per-deploy rows from `listDeploymentsByProject`, with `allocatedMemoryMi`
 *     = the project's per-deploy cap for live statuses, 0 otherwise
 *   - aggregate allocated = sum of running rows' caps (== count × per-deploy cap)
 *   - actual memory/CPU via an on-demand `listAppPodMetrics(APPS_NAMESPACE)`
 *     call, filtered in-memory by `projectId` and grouped by `deploymentId`.
 *     One extra k8s round-trip per page load — fine for user-initiated reads.
 *
 * Limits come from `getEffectiveProjectLimits(project, user)` — three-tier
 * defaulting (project override → owner override → platform default). The
 * `user` arg is the project owner (callers resolve owner via the project
 * record and pass through). Collaborators viewing the page see the same
 * numbers the owner sees.
 *
 * Takes the full `project` record (not just an id) because the caller — the
 * /api/projects/:id/usage route — already has the project from the auth
 * lookup. Re-resolving would be a wasted DB hit.
 *
 * Returns a fully-populated `ProjectUsageResponse`. Never throws — any
 * sub-fetch failure (Harbor, metrics-server) degrades gracefully so the page
 * always renders something useful.
 */
export async function computeProjectUsage(
  project: Project,
  user: User
): Promise<ProjectUsageResponse> {
  const projectId = project.id;
  const limits = getEffectiveProjectLimits(project, user);

  // Disk — best-effort. A flaky Harbor shouldn't 500 the page.
  let diskBytes = 0;
  try {
    diskBytes = await getProjectRepositorySizeBytes(projectId);
  } catch (err) {
    console.error(
      `[quotas] project-usage: Harbor query failed for project ${projectId}, returning 0:`,
      err instanceof Error ? err.message : err
    );
  }
  const diskGi = Math.ceil((diskBytes / 1024 ** 3) * 1000) / 1000;

  // Deployments for this project, newest-first (matches listDeploymentsByProject's sort).
  const deployments = await listDeploymentsByProject(projectId);

  // Per-deploy rows. Allocated caps apply only to live statuses; failed/destroyed
  // rows show 0 so the user can see "this deploy isn't consuming resources".
  const rows: ProjectUsageDeployment[] = deployments.map((d) => {
    const isLive = LIVE_STATUSES.has(d.status);
    return {
      id: d.id,
      status: d.status,
      createdAt: d.createdAt,
      allocatedMemoryMi: isLive ? limits.perDeployMemoryMi : 0,
      allocatedCpuM: isLive ? limits.perDeployCpuM : 0,
    };
  });

  // Aggregate allocated = sum across running rows. Pre-computed counts avoid a
  // second pass; the per-deploy cap is uniform so this equals count × cap.
  let runningCount = 0;
  let allocatedMem = 0;
  let allocatedCpu = 0;
  for (const r of rows) {
    if (LIVE_STATUSES.has(r.status)) {
      runningCount += 1;
      allocatedMem += r.allocatedMemoryMi ?? 0;
      allocatedCpu += r.allocatedCpuM ?? 0;
    }
  }

  // Actuals: one on-demand call to metrics-server, filtered by projectId.
  // Per-deploy attribution via the `web-deploy/deployment-id` pod label that
  // deploy-orchestrator/manifests.ts stamps on every app pod.
  let actualMem: number | undefined;
  let actualCpu: number | undefined;
  let actualAt: string | undefined;
  try {
    const pods = await listAppPodMetrics(APPS_NAMESPACE);
    const projectPods = pods.filter((p) => p.projectId === projectId);
    if (projectPods.length > 0) {
      let memBytes = 0;
      let cpuCenti = 0;
      // Per-deploy breakdown — join pod → deploymentId so the table can show
      // which deploy is actually using the resources.
      const byDeploy = new Map<string, { mem: number; cpu: number }>();
      for (const p of projectPods) {
        memBytes += p.memoryBytes;
        cpuCenti += p.cpuCentiCores;
        const key = p.deploymentId || '_unknown';
        const prev = byDeploy.get(key) ?? { mem: 0, cpu: 0 };
        prev.mem += p.memoryBytes;
        prev.cpu += p.cpuCentiCores;
        byDeploy.set(key, prev);
      }
      actualMem = Math.round(memBytes / 1024 / 1024);
      // Centicores → millicores (×10) for parity with `perDeployCpuM` / `maxCpuM`.
      actualCpu = cpuCenti * 10;
      actualAt = new Date().toISOString();
      // Merge per-deploy actuals into the rows. Pods whose deploymentId we
      // can't resolve (label missing — shouldn't happen for app pods) land
      // under '_unknown' and are surfaced only in the aggregate.
      for (const r of rows) {
        const m = byDeploy.get(r.id);
        if (m && (m.mem > 0 || m.cpu > 0)) {
          r.actualMemoryMi = Math.round(m.mem / 1024 / 1024);
          r.actualCpuM = m.cpu * 10;
        }
      }
    }
  } catch (err) {
    // metrics-server outage / unavailable. Page still renders; just no actuals.
    console.error(
      `[quotas] project-usage: listAppPodMetrics failed for project ${projectId}, skipping actuals:`,
      err instanceof Error ? err.message : err
    );
  }

  // Network — best-effort per-project egress via CF Zone Analytics. The
  // hostname set (stable URL + platform-zone custom domains) is resolved by
  // the shared `resolveProjectEgressHosts` helper so this page attributes
  // a project's egress identically to the user-level meter (`refreshUser­
  // NetworkUsage` sums the same helper across all the owner's projects →
  // user total = Σ project totals). Degrades to "section hidden" if CF
  // isn't configured or any sub-step throws.
  let networkEgressBytes: number | undefined;
  let networkMonthAnchor: string | undefined;
  try {
    const hosts = resolveProjectEgressHosts(project);
    if (hosts.length > 0) {
      // readNetworkUsage applies the lazy monthly rollover (idempotent) and
      // gives us the owner's anchor so this project's window is a true slice
      // of the user's monthly total.
      const net = await readNetworkUsage(user);
      networkEgressBytes = await fetchProjectEgress(hosts, net.monthAnchor);
      networkMonthAnchor = net.monthAnchor;
    }
  } catch (err) {
    console.error(
      `[quotas] project-usage: network egress query failed for project ${projectId}, skipping:`,
      err instanceof Error ? err.message : err
    );
  }

  return {
    limits,
    userLimits: getEffectiveLimits(user),
    usage: {
      diskGi,
      runningDeployments: runningCount,
      totalDeployments: deployments.length,
      allocatedMemoryMi: allocatedMem,
      allocatedCpuM: allocatedCpu,
      actualMemoryMi: actualMem,
      actualCpuM: actualCpu,
      actualMetricsAt: actualAt,
      networkEgressBytes,
      networkMonthAnchor,
    },
    deployments: rows,
  };
}

// ─── Project-scoped helpers (used by the deploy gate) ────────────────────────

/**
 * Count of this project's deployments in a live-pod status (`queued`,
 * `building`, `deploying`, `ready`). Used by the deploy gate's `maxDeployments`
 * check, scoped to THIS project only (no user-aggregate gate anymore — see
 * the per-project limits plan).
 *
 * Uses `listDeploymentsByProject` (already filtered) so we don't pull the
 * entire deployments table into memory. Empty result for projects with no
 * deploys.
 */
export async function countProjectRunningDeploys(projectId: string): Promise<number> {
  const deployments = await listDeploymentsByProject(projectId);
  return deployments.filter((d) => LIVE_STATUSES.has(d.status)).length;
}

/**
 * Sum of `perDeployMemoryMi` across this project's running deploys, in MiB.
 * = `count × limits.perDeployMemoryMi` (per-deploy cap is uniform). Used by
 * the deploy gate's aggregate memory check.
 *
 * `limits` is the project's EFFECTIVE limits (caller resolves via
 * `getEffectiveProjectLimits`) — passed in so the caller doesn't pay for a
 * second resolution when it already has them.
 */
export async function computeProjectMemoryUsage(
  projectId: string,
  limits: ResourceLimits
): Promise<number> {
  const count = await countProjectRunningDeploys(projectId);
  // null per-deploy cap (= unlimited) contributes 0 — there's no ceiling to
  // count against. The gate skips the aggregate check when the project cap is
  // null, so this value is informational only in that case.
  return count * (limits.perDeployMemoryMi ?? 0);
}

/** Same as `computeProjectMemoryUsage` but for CPU (millicores). */
export async function computeProjectCpuUsage(
  projectId: string,
  limits: ResourceLimits
): Promise<number> {
  const count = await countProjectRunningDeploys(projectId);
  return count * (limits.perDeployCpuM ?? 0);
}

/**
 * Total image storage for THIS project, in GiB. Single Harbor call (vs the
 * user-scoped variant which iterates all the owner's projects). Used by the
 * deploy gate's disk check.
 *
 * Best-effort: a Harbor failure returns 0 (matches the user-scoped variant's
 * behavior — disk reads never block deploys).
 */
export async function computeProjectDiskUsageGi(projectId: string): Promise<number> {
  let bytes = 0;
  try {
    bytes = await getProjectRepositorySizeBytes(projectId);
  } catch (err) {
    console.error(
      `[quotas] project disk-usage: Harbor query failed for project ${projectId}, returning 0:`,
      err instanceof Error ? err.message : err
    );
  }
  return Math.ceil((bytes / 1024 ** 3) * 1000) / 1000;
}
