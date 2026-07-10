import type { ResourceUsage, User } from '@web-deploy/shared-types';
import { listAppPodMetrics } from '@web-deploy/k8s-client';
import { listUsers, patchUser } from '../db/users.ts';
import { listProjects } from '../db/projects.ts';

/**
 * Actual-usage scraper — periodically snapshots metrics-server data for every
 * running app pod, sums per user, and persists the result on
 * `user.resourceUsage.actualMemoryMi` / `actualCpuM` / `actualMetricsAt`.
 *
 * Complements the deterministic gate (`check.ts` keys off `count × perDeployCap`,
 * the *allocated* ceiling) by giving users a "this is what your pods are
 * actually using right now" number for diagnostics. The gate stays allocation-
 * based deliberately — gating on actual would let an idle user squeeze in
 * extra deploys that OOM the node the moment traffic arrives.
 *
 * Cadence: 5 minutes. metrics-server updates roughly every 60s, so polling
 * faster is wasteful; polling slower makes the "X minutes ago" caption drift.
 *
 * Attribution: pod → project (via `web-deploy/project-id` label) → ownerId.
 * Same ownership model as memory/CPU/disk in `usage.ts`. Collaborators
 * deploying to someone else's project contribute to the OWNER's snapshot.
 *
 * Error isolation: one bad metrics-server response (or a single user with a
 * giant fleet) shouldn't block the others. Failures are caught + logged +
 * the loop continues.
 */

const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';

/**
 * Refresh every user's `actual*` snapshot. The hot path is:
 *
 *   1. ONE PodMetrics fetch for the whole apps namespace (cheap — metrics-
 *      server aggregates per namespace, not per pod).
 *   2. ONE projects list (to map projectId → ownerId).
 *   3. Sum each user's pods in-memory.
 *   4. ONE patchUser per user whose numbers moved.
 *
 * That's O(1) k8s API calls regardless of fleet size — the only per-user work
 * is in-process aggregation and the patchUser write.
 */
export async function refreshAllUsersActualUsage(): Promise<void> {
  const startedAt = Date.now();
  let users = 0;
  let updated = 0;
  try {
    const [pods, projects, usersList] = await Promise.all([
      listAppPodMetrics(APPS_NAMESPACE).catch((err) => {
        // metrics-server outage shouldn't kill the loop. Log loudly because
        // this affects every user — they'll all see stale data.
        console.error(
          '[metrics-scraper] listAppPodMetrics failed; skipping tick:',
          err instanceof Error ? err.message : err
        );
        return null;
      }),
      listProjects(),
      listUsers(),
    ]);
    if (!pods) return; // already logged above

    users = usersList.length;

    // Build projectId → ownerId index once. Multiple pods per project, so
    // this lookup is reused inside the per-user aggregation below.
    const ownerByProject = new Map<string, string>();
    for (const p of projects) {
      if (p.ownerId) ownerByProject.set(p.id, p.ownerId);
    }

    // Aggregate per user. Single pass over the metrics list; each pod's bytes
    // + centicores land in exactly one user's bucket.
    const memByUser = new Map<string, number>();
    const cpuByUser = new Map<string, number>();
    for (const snap of pods) {
      const ownerId = ownerByProject.get(snap.projectId);
      if (!ownerId) continue; // project gone or no owner — skip
      memByUser.set(ownerId, (memByUser.get(ownerId) ?? 0) + snap.memoryBytes);
      cpuByUser.set(ownerId, (cpuByUser.get(ownerId) ?? 0) + snap.cpuCentiCores);
    }

    const stampedAt = new Date().toISOString();
    await Promise.all(
      usersList.map(async (user) => {
        try {
          const memBytes = memByUser.get(user.id) ?? 0;
          const cpuCenti = cpuByUser.get(user.id) ?? 0;
          const memMi = Math.round(memBytes / 1024 / 1024);
          // CPU: convert centicores → millicores (×10) for parity with the
          // existing `perDeployCpuM` / `maxCpuM` field shape.
          const cpuM = cpuCenti * 10;
          if (!user.resourceUsage) {
            // No usage record at all — seedUserResourceUsage should have
            // created one, but if it didn't, skip rather than crash. The
            // next boot migration will backfill.
            return;
          }
          const prev = user.resourceUsage;
          // Skip the write if nothing moved AND the snapshot is recent (within
          // one tick). Avoids a needless DB write every tick for idle users.
          if (
            prev.actualMemoryMi === memMi &&
            prev.actualCpuM === cpuM &&
            prev.actualMetricsAt
          ) {
            return;
          }
          const next: ResourceUsage = {
            ...prev,
            actualMemoryMi: memMi,
            actualCpuM: cpuM,
            actualMetricsAt: stampedAt,
          };
          await patchUser(user.id, { resourceUsage: next });
          updated += 1;
        } catch (err) {
          console.error(
            `[metrics-scraper] failed to persist actual-usage snapshot for user ${user.id}:`,
            err instanceof Error ? err.message : err
          );
        }
      })
    );
  } catch (err) {
    console.error(
      '[metrics-scraper] refreshAllUsersActualUsage top-level failure:',
      err instanceof Error ? err.message : err
    );
    return;
  }
  const elapsed = Date.now() - startedAt;
  console.log(
    `[metrics-scraper] snapshot complete: ${updated}/${users} user(s) updated in ${elapsed}ms`
  );
}

/**
 * Boot hook. Starts the 5-minute snapshot loop AND fires one immediate tick
 * so freshly-restarted control-planes have real numbers on `/settings/usage`
 * without waiting 5 minutes.
 *
 * `unref()` so the interval doesn't keep the event loop alive on shutdown —
 * same pattern as `startNetworkMeter`.
 */
export function startMetricsScraper(): NodeJS.Timeout {
  void refreshAllUsersActualUsage().catch((err) => {
    console.error(
      '[metrics-scraper] initial snapshot failed:',
      err instanceof Error ? err.message : err
    );
  });
  const handle = setInterval(() => {
    void refreshAllUsersActualUsage().catch((err) => {
      console.error(
        '[metrics-scraper] scheduled snapshot failed:',
        err instanceof Error ? err.message : err
      );
    });
  }, 5 * 60 * 1000);
  handle.unref();
  console.log('[metrics-scraper] started — 5min metrics-server snapshot loop');
  return handle;
}

/**
 * Read helper for callers that want just this user's actual snapshot without
 * running the full loop. Used by `/api/me/usage` so the dashboard always sees
 * the most recent scrape even between ticks.
 */
export function readActualUsage(user: User): {
  memoryMi: number | undefined;
  cpuM: number | undefined;
  snapshotAt: string | undefined;
} {
  const u = user.resourceUsage;
  if (!u) return { memoryMi: undefined, cpuM: undefined, snapshotAt: undefined };
  return {
    memoryMi: u.actualMemoryMi,
    cpuM: u.actualCpuM,
    snapshotAt: u.actualMetricsAt,
  };
}
