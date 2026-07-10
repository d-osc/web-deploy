import type { Project, QuotaCheckResult, ResourceLimits, User } from '@web-deploy/shared-types';
import { RUNTIME_RESOURCE_LIMITS, RUNTIME_PROJECT_LIMITS } from './defaults.ts';
import {
  computeProjectCpuUsage,
  computeProjectDiskUsageGi,
  computeProjectMemoryUsage,
  countProjectRunningDeploys,
  getEffectiveProjectLimits,
  readNetworkUsage,
} from './usage.ts';
import { getUser } from '../db/users.ts';

/**
 * Typed error thrown by the deployment-creation helpers when a quota check
 * fails. Route handlers catch this and translate it into a 402 response. The
 * `result` carries the structured `{ resource, limit, used, message }` body
 * that the dashboard surfaces directly.
 *
 * Putting the check inside `createGitDeployment` / `createZipDeployment`
 * (rather than at each route) means ALL deploy paths get gated uniformly —
 * manual deploys, webhooks, retries. A webhook that would push a project over
 * quota fails fast with a clear reason in the logs.
 */
export class QuotaExceededError extends Error {
  readonly result: Extract<QuotaCheckResult, { ok: false }>;
  constructor(result: Extract<QuotaCheckResult, { ok: false }>) {
    super(result.message);
    this.name = 'QuotaExceededError';
    this.result = result;
  }
}

/**
 * Resolve the per-deploy caps (memory + CPU) that get stamped on this
 * project's K8s `resources.limits`. Three-tier defaulting via
 * `getEffectiveProjectLimits(project, user)`:
 *
 *   1. `project.resourceLimits`  (per-project admin override)
 *   2. `user.resourceLimits`     (per-user admin override, set on /users)
 *   3. `RUNTIME_PROJECT_LIMITS`  (env-configurable; unlimited when env unset)
 *
 * Returns `null` for either cap when the resolved limit is unlimited — the
 * manifest builder then omits that dimension from `resources.limits` (pods
 * run bounded only by node capacity + their declared `requests`).
 *
 * Falls back to `RUNTIME_PROJECT_LIMITS` when the project has no owner or the
 * owner record is gone — the deploy must still proceed, just using the
 * project-scoped default sizing.
 */
export async function resolvePerDeployCaps(
  project: Project
): Promise<{ memoryMi: number | null; cpuM: number | null; limits: ResourceLimits }> {
  if (!project.ownerId) {
    return {
      memoryMi: RUNTIME_PROJECT_LIMITS.perDeployMemoryMi,
      cpuM: RUNTIME_PROJECT_LIMITS.perDeployCpuM,
      limits: RUNTIME_PROJECT_LIMITS,
    };
  }
  const user = await getUser(project.ownerId);
  if (!user) {
    return {
      memoryMi: RUNTIME_PROJECT_LIMITS.perDeployMemoryMi,
      cpuM: RUNTIME_PROJECT_LIMITS.perDeployCpuM,
      limits: RUNTIME_PROJECT_LIMITS,
    };
  }
  const limits = getEffectiveProjectLimits(project, user);
  return {
    memoryMi: limits.perDeployMemoryMi,
    cpuM: limits.perDeployCpuM,
    limits,
  };
}

/**
 * Deploy-time quota gate. Called by the deployment-create handler BEFORE
 * `createGitDeployment()` / `saveDeployment()`. On reject, the route returns
 * `402 Payment Required` with the result body — the dashboard surfaces
 * `message` directly under the deploy button.
 *
 * Checks run in cost order (cheap→expensive) and first-failure-wins: the
 * caller learns the most actionable reason, not all of them. All checks are
 * against the project's effective limits (per-project override, else owner's
 * override, else platform default — resolved by `getEffectiveProjectLimits`).
 *
 * Per-project model: memory/CPU/disk/count are scoped to THIS project only
 * (no user-aggregate gate). Network stays user-scoped because egress is
 * CF-account-attributed, not project-attributed.
 *
 * `proposedMemoryMi` / `proposedCpuM` are the per-deploy caps that WILL be
 * stamped on this deployment's K8s `resources.limits`. Today that's always
 * `limits.perDeploy*`, but accepting them as parameters keeps the gate honest
 * if per-deploy sizing ever decouples from the project cap. Both are `number |
 * null`: null means the cap is unlimited and the per-deploy check is skipped
 * (the manifest builder also omits `resources.limits` in that dimension).
 *
 * Each aggregate check is gated on its own limit being non-null — a null
 * ceiling means "unlimited" and the check is skipped, not failed.
 *
 * NB: countProjectRunningDeploys does NOT count the proposed deploy itself
 * (it's not persisted yet at gate time), so the count check is `count + 1 > limit`.
 */
export async function checkDeployQuota(
  project: Project,
  user: User,
  proposedMemoryMi: number | null,
  proposedCpuM: number | null
): Promise<QuotaCheckResult> {
  const limits = getEffectiveProjectLimits(project, user);

  // ─── Per-deploy caps (no I/O — cheapest) ──────────────────────────────
  // Skipped entirely when the cap is null (unlimited) — and when the proposal
  // itself is null there's nothing to compare.
  if (
    limits.perDeployMemoryMi !== null &&
    proposedMemoryMi !== null &&
    proposedMemoryMi > limits.perDeployMemoryMi
  ) {
    return fail(
      'perDeployMemoryMi',
      limits.perDeployMemoryMi,
      proposedMemoryMi,
      `Per-deploy memory (${proposedMemoryMi}Mi) exceeds this project's cap of ${limits.perDeployMemoryMi}Mi. ` +
        "Ask an admin to raise the project's per-deploy memory limit."
    );
  }
  if (
    limits.perDeployCpuM !== null &&
    proposedCpuM !== null &&
    proposedCpuM > limits.perDeployCpuM
  ) {
    return fail(
      'perDeployCpuM',
      limits.perDeployCpuM,
      proposedCpuM,
      `Per-deploy CPU (${proposedCpuM}m) exceeds this project's cap of ${limits.perDeployCpuM}m. ` +
        "Ask an admin to raise the project's per-deploy CPU limit."
    );
  }

  // ─── Aggregate memory + CPU + count (1 DB scan via listDeploymentsByProject) ─
  const [usedMemory, usedCpu, runningCount] = await Promise.all([
    computeProjectMemoryUsage(project.id, limits),
    computeProjectCpuUsage(project.id, limits),
    countProjectRunningDeploys(project.id),
  ]);

  // Aggregate checks: skip when the corresponding ceiling is null (unlimited)
  // OR when the proposed value itself is null (per-deploy cap is unlimited).
  const proposedMem = proposedMemoryMi ?? 0;
  const proposedCpu = proposedCpuM ?? 0;
  if (
    limits.maxMemoryMi !== null &&
    usedMemory + proposedMem > limits.maxMemoryMi
  ) {
    return fail(
      'maxMemoryMi',
      limits.maxMemoryMi,
      usedMemory,
      `Project aggregate memory would reach ${usedMemory + proposedMem}Mi ` +
        `(limit ${limits.maxMemoryMi}Mi). Tear down an existing deploy in this project or ask an admin to raise the project's memory limit.`
    );
  }
  if (
    limits.maxCpuM !== null &&
    usedCpu + proposedCpu > limits.maxCpuM
  ) {
    return fail(
      'maxCpuM',
      limits.maxCpuM,
      usedCpu,
      `Project aggregate CPU would reach ${usedCpu + proposedCpu}m ` +
        `(limit ${limits.maxCpuM}m). Tear down an existing deploy in this project or ask an admin to raise the project's CPU limit.`
    );
  }

  // ─── Deployment count ─────────────────────────────────────────────────
  // +1 because the proposed deploy isn't on disk yet — countProjectRunningDeploys
  // returns the existing total, not including this one.
  if (
    limits.maxDeployments !== null &&
    runningCount + 1 > limits.maxDeployments
  ) {
    return fail(
      'maxDeployments',
      limits.maxDeployments,
      runningCount,
      `This project has ${runningCount} running deployment(s) and the limit is ${limits.maxDeployments}. ` +
        'Cancel or delete an existing deploy in this project first.'
    );
  }

  // ─── Disk ─────────────────────────────────────────────────────────────
  const usedDisk = await computeProjectDiskUsageGi(project.id);
  if (limits.maxDiskGi !== null && usedDisk > limits.maxDiskGi) {
    return fail(
      'maxDiskGi',
      limits.maxDiskGi,
      usedDisk,
      `Image storage for this project is ${usedDisk.toFixed(2)}GiB (limit ${limits.maxDiskGi}Gi). ` +
        "Delete old images from this project or ask an admin to raise the project's disk limit."
    );
  }

  // ─── Network (user-scoped — CF attribution is per-account, not per-project) ─
  // The network ceiling lives on the USER (not the project) — egress is
  // metered by CF account, and an account can serve multiple projects. The
  // user's effective limits carry the network cap.
  const net = await readNetworkUsage(user);
  const userLimits = user.resourceLimits ?? RUNTIME_RESOURCE_LIMITS;
  if (
    userLimits.maxNetworkBytesPerMonth !== null &&
    net.bytes > userLimits.maxNetworkBytesPerMonth
  ) {
    return fail(
      'maxNetworkBytesPerMonth',
      userLimits.maxNetworkBytesPerMonth,
      net.bytes,
      `Monthly network egress is ${(net.bytes / 1024 / 1024 / 1024).toFixed(2)}GiB ` +
        `(limit ${(userLimits.maxNetworkBytesPerMonth / 1024 / 1024 / 1024).toFixed(0)}GiB). ` +
        `Resets on ${nextResetDate(net.monthAnchor)}.`
    );
  }

  return { ok: true };
}

function fail(
  resource: string,
  limit: number,
  used: number,
  message: string
): QuotaCheckResult {
  return { ok: false, resource, limit, used, message };
}

/**
 * Compute the next month-anchor ISO date (one month after the current anchor).
 * Used in error messages so the user knows when the counter resets. Kept here
 * instead of usage.ts because it's purely formatting for a failure message.
 */
function nextResetDate(currentAnchorIso: string): string {
  const anchor = new Date(currentAnchorIso);
  // Advance one calendar month, clamping the day to the new month's length.
  const next = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
  return next.toISOString();
}
