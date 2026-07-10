import {
  type ResourceLimits,
} from '@web-deploy/shared-types';

/**
 * Runtime-effective resource-limit defaults, overridable via `.env`.
 *
 * The compile-time constants in `shared-types` (`DEFAULT_RESOURCE_LIMITS` /
 * `DEFAULT_PROJECT_LIMITS`) are the last-resort fallbacks — they're also
 * imported by the dashboard bundle for placeholder text, where `process.env`
 * isn't available. THIS module is server-only: it reads env vars at boot and
 * produces the values the control-plane actually enforces. Every server-side
 * resolver (`getEffectiveLimits`, `getEffectiveProjectLimits`, gate fallbacks,
 * route seed logic) MUST import from here, never from `shared-types` directly.
 *
 * Restart the control-plane to pick up `.env` changes (the values are read
 * once at module load — no runtime re-read).
 *
 * **Per-deploy cap = aggregate max.** There is no separate per-deploy sizing
 * knob. `perDeployMemoryMi` / `perDeployCpuM` are kept on the `ResourceLimits`
 * shape (K8s manifests + meters read them) but are ALWAYS aliased to the
 * corresponding `maxMemoryMi` / `maxCpuM`. One deploy can use the project's
 * entire memory/CPU budget; a second deploy eats the aggregate check.
 *
 * **Unlimited by default.** Each env var is OPTIONAL. When UNSET or EMPTY the
 * corresponding limit is `null` (= unlimited — gate skips the check, K8s
 * manifest omits `resources.limits`). When set to a positive integer the
 * limit is enforced at that value. Invalid values (≤0, NaN, non-numeric) also
 * fall back to unlimited — fail open, not closed.
 *
 * Env vars:
 *
 *   QUOTA_DEFAULT_MAX_MEMORY_MIB          aggregate memory ceiling (MiB)  unset=unlimited
 *   QUOTA_DEFAULT_MAX_CPU_M               aggregate CPU ceiling (m)       unset=unlimited
 *   QUOTA_DEFAULT_MAX_DEPLOYMENTS         max running deploys             unset=unlimited
 *   QUOTA_DEFAULT_MAX_DISK_GIB            disk ceiling (GiB)              unset=unlimited
 *   QUOTA_DEFAULT_MAX_NETWORK_GIB         monthly network (GiB)           unset=unlimited
 *
 *   QUOTA_DEFAULT_PROJECT_MAX_MEMORY_MIB  per-project memory ceiling      unset=unlimited
 *   QUOTA_DEFAULT_PROJECT_MAX_CPU_M       per-project CPU ceiling         unset=unlimited
 *   QUOTA_DEFAULT_PROJECT_MAX_DISK_GIB    per-project disk ceiling        unset=unlimited
 */

/**
 * Parse a positive integer env var. Returns `null` (= unlimited) when the var
 * is unset, empty, non-numeric, NaN, or ≤ 0. The "fail-open to unlimited"
 * policy is deliberate — a typo in `.env` shouldn't lock the cluster down
 * silently. Centralised so every field gets identical validation.
 */
function envLimit(key: string): number | null {
  const raw = process.env[key];
  if (!raw) return null;
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Gibibyte → bytes. `QUOTA_DEFAULT_MAX_NETWORK_GIB` is specified in GiB but
 *  stored as bytes (matches the `maxNetworkBytesPerMonth` field unit). */
const GIB_TO_BYTES = 1024 ** 3;

// ─── User-level defaults ────────────────────────────────────────────────────
// Resolve the max fields first, then alias per-deploy to them (per-deploy cap
// = aggregate max — no separate sizing knob). null propagates: when the max
// is unlimited, so is the per-deploy cap.
const userMaxMemoryMi = envLimit('QUOTA_DEFAULT_MAX_MEMORY_MIB');
const userMaxCpuM = envLimit('QUOTA_DEFAULT_MAX_CPU_M');

/**
 * User-level defaults (shown on `/settings/usage`, used as the inheritance
 * template when an admin hasn't explicitly set a user's limits).
 */
export const RUNTIME_RESOURCE_LIMITS: ResourceLimits = {
  perDeployMemoryMi: userMaxMemoryMi,
  perDeployCpuM: userMaxCpuM,
  maxMemoryMi: userMaxMemoryMi,
  maxCpuM: userMaxCpuM,
  maxDeployments: envLimit('QUOTA_DEFAULT_MAX_DEPLOYMENTS'),
  maxDiskGi: envLimit('QUOTA_DEFAULT_MAX_DISK_GIB'),
  maxNetworkBytesPerMonth: (() => {
    const gib = envLimit('QUOTA_DEFAULT_MAX_NETWORK_GIB');
    return gib === null ? null : gib * GIB_TO_BYTES;
  })(),
};

// ─── Project-level defaults ─────────────────────────────────────────────────
// Project max fields override the user-level ones; per-deploy aliases follow.
const projectMaxMemoryMi = envLimit('QUOTA_DEFAULT_PROJECT_MAX_MEMORY_MIB');
const projectMaxCpuM = envLimit('QUOTA_DEFAULT_PROJECT_MAX_CPU_M');

/**
 * Project-level defaults. Inherits non-overridden fields from
 * `RUNTIME_RESOURCE_LIMITS`, then applies the three project-specific ceilings
 * (memory, CPU, disk) on top. Per-deploy caps alias to the project maxes so a
 * single deploy can use this project's entire budget.
 */
export const RUNTIME_PROJECT_LIMITS: ResourceLimits = {
  ...RUNTIME_RESOURCE_LIMITS,
  perDeployMemoryMi: projectMaxMemoryMi,
  perDeployCpuM: projectMaxCpuM,
  maxMemoryMi: projectMaxMemoryMi,
  maxCpuM: projectMaxCpuM,
  maxDiskGi: envLimit('QUOTA_DEFAULT_PROJECT_MAX_DISK_GIB'),
};
