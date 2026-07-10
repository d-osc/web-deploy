import { startBuild } from '@web-deploy/build-orchestrator';
import {
  startDeploy,
  teardownDeploy,
  applyProjectStableRouting,
} from '@web-deploy/deploy-orchestrator';
import {
  deleteJob,
  getDeploymentStatus,
  getJobStatus,
} from '@web-deploy/k8s-client';
import {
  listDeployments,
  patchDeployment,
  saveDeployment,
  listInflightDeploymentsByProject,
  listReadyMainDeploymentsByProject,
  getDeployment,
} from './db/deployments.ts';
import { listEnvVarsByProject, scopeOf } from './db/env-vars.ts';
import { decrypt } from './crypto/aes.ts';
import { getVcsToken } from './db/vcs-tokens.ts';
import { getNotificationConfig } from './db/notifications.ts';
import { dispatchNotification, decryptTargets } from './notifications/dispatch.ts';
import { reportCommitStatus, type CommitState } from './webhooks/commit-status.ts';
import { zipUrlFor } from './uploads/storage.ts';
import { deploymentHostSegment } from './projects/slug.ts';
import type {
  Engine,
  GitProvider,
  NotificationEvent,
  ProjectSourceKind,
  PullRequestEvent,
  Deployment,
  DeploymentKind,
} from '@web-deploy/shared-types';
import { RUNTIME_RESOURCE_LIMITS } from './quotas/defaults.ts';

const BUILD_NAMESPACE = process.env.BUILD_NAMESPACE ?? 'web-deploy-build';
const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';
const POLL_INTERVAL_MS = 5000;
/**
 * Per-phase wall-clock budget for a single deploy. Configurable so larger
 * builds (Next.js AOT, etc.) can raise it without code changes. We clamp the
 * floor at 60s so a typo can't effectively disable the watchdog.
 */
const MAX_BUILD_DURATION_MS = Math.max(
  Number(process.env.MAX_BUILD_DURATION_MS ?? 15 * 60 * 1000),
  60_000
);
const MAX_DEPLOY_DURATION_MS = Math.max(
  Number(process.env.MAX_DEPLOY_DURATION_MS ?? 10 * 60 * 1000),
  60_000
);

const activePollers = new Map<string, NodeJS.Timeout>();

interface PreviewContext {
  host: string;
  sha: string;
  provider: GitProvider;
  repo: string;
}

function previewHostname(prNumber: number): string {
  return `pr-${prNumber}`;
}

/**
 * Send a commit status to the project's git provider. Token is fetched lazily
 * so missing/expired tokens are silently ignored (we don't want to fail a
 * deployment just because status reports are unavailable). Errors are logged.
 */
async function reportPreviewStatus(
  projectId: string,
  preview: PreviewContext,
  state: CommitState,
  description: string,
  targetUrl?: string
): Promise<void> {
  try {
    const stored = await getVcsToken(projectId);
    if (!stored) return;
    const token = decrypt(stored.encryptedToken);
    await reportCommitStatus({
      provider: preview.provider,
      repo: preview.repo,
      sha: preview.sha,
      state,
      targetUrl,
      description,
      token,
    });
  } catch (err) {
    console.warn(`[preview] commit-status ${state} failed for ${projectId}:`, err);
  }
}

/**
 * Fire a deploy-lifecycle notification to whichever Slack/Discord webhook(s)
 * the project has configured. No-op when neither is set. Project name is
 * fetched fresh so renamed projects still display correctly; missing projects
 * (deleted mid-deploy) silently skip dispatch.
 */
async function notify(
  projectId: string,
  event: NotificationEvent,
  title: string,
  opts: { url?: string; detail?: string } = {}
): Promise<void> {
  try {
    const stored = await getNotificationConfig(projectId);
    if (!stored || (!stored.encryptedSlackUrl && !stored.encryptedDiscordUrl)) return;
    const { listProjects } = await import('./db/projects.ts');
    const projects = await listProjects();
    const project = projects.find((p) => p.id === projectId);
    if (!project) return;
    await dispatchNotification(
      projectId,
      decryptTargets(stored),
      {
        projectName: project.name,
        event,
        title,
        url: opts.url,
        detail: opts.detail,
      }
    );
  } catch (err) {
    console.warn(`[notify] ${event} dispatch failed for ${projectId}:`, err);
  }
}

export interface TriggerBuildInput {
  deploymentId: string;
  projectId: string;
  /**
   * Project slug, used to derive the stable URL host on first successful
   * main-branch deploy (`<slug>.<APPS_BASE_DOMAIN>`). Optional for back-compat
   * — legacy callers without it get a runtime error inside
   * applyProjectStableRouting if APPS_BASE_DOMAIN is set but no slug was
   * passed. New callers should always thread it through.
   */
  slug: string;
  /**
   * The deployment's source sha (git commit SHA, or `zip-<timestamp>` for
   * zip uploads, or rollback source sha). Used to build the per-deployment
   * URL: `<short-sha>-<slug>-<username>.<base>`. Required.
   */
  sha: string;
  /**
   * Username of the user who triggered this deploy. Becomes the third
   * segment of the per-deployment URL. Optional — falls back to 'deploy'
   * when absent (e.g. webhook-triggered git deploys where we only have
   * commitAuthor, which is read off the Deployment record at URL-build time).
   */
  triggeredBy?: string;
  framework: string;
  gitSource: { provider: GitProvider; repo: string; branch: string };
  /**
   * JS/TS runtime engine. Threads through to startBuild → getDockerfile so
   * runtime-frameworks (next) pick the right base image. Optional for back-compat;
   * defaults to 'node' inside startBuild.
   */
  engine?: Engine;
  /**
   * Engine version ('22', '1', '3.12', etc.). Threads through to startBuild
   * for image-tag substitution. Optional — factory falls back to
   * `DEFAULT_ENGINE_VERSION[engine]` when undefined (legacy projects).
   */
  engineVersion?: string;
  /**
   * Source kind — git or zip. Defaults to 'git' for back-compat. When 'zip',
   * the input.gitSource field is ignored and the kaniko init container
   * fetches the project's zip from the control plane's HTTP endpoint.
   */
  sourceKind?: ProjectSourceKind;
  /**
   * Path prefix the init script strips after unzipping (zip source only).
   * Empty/undefined means files are at the zip root. Non-empty
   * ('myproject/') means the zip wraps a single top-level directory and
   * the init container lifts its contents to /workspace before kaniko
   * runs. Computed by findStripPrefix() at upload time, stored on Project.
   */
  zipStripPrefix?: string;
  /** When set, the Kaniko job checks out this exact sha (used by PR previews). */
  gitSha?: string;
  /** When set, this is a preview build: emits commit statuses + uses preview host. */
  preview?: PreviewContext;
  /**
   * Optional override for package.json's `scripts` field. When set, the
   * build patches package.json with this object (REPLACE, not merge) before
   * running npm ci/build. Undefined = use the source's scripts verbatim.
   */
  customScripts?: Record<string, string>;
  /**
   * Script name to run for the build step (default 'build'). Empty string =
   * skip build entirely. When set to a name that isn't in scripts (after the
   * customScripts override), the build step is skipped.
   */
  buildScript?: string;
  /**
   * Script name to run AFTER the default install (npm ci / bun install).
   * Empty/undefined = no extra setup. When set, `npm run <installScript>`
   * runs after the engine's default install completes.
   */
  installScript?: string;
  /**
   * Script name to run as the runtime entrypoint (default 'start'). Must
   * exist in the final scripts (after override) for the pod to start.
   */
  startScript?: string;
  /**
   * Per-deploy memory cap (MiB). Resolved from the project owner's
   * `perDeployMemoryMi` at deploy-create time by `routes/deployments.ts` and
   * threaded through to `startDeploy()` so the K8s Deployment manifest carries
   * an explicit `resources.limits.memory`. Optional for back-compat — older
   * callers default to the env-configurable platform default (see `quotas/defaults.ts`).
   * `null` = unlimited (the limits block is omitted for that dimension).
   */
  memoryMi?: number | null;
  /**
   * Per-deploy CPU cap (millicores). Same lifecycle as `memoryMi`.
   */
  cpuM?: number | null;
}

export async function triggerBuild(input: TriggerBuildInput): Promise<void> {
  // Pull env vars early so we can split them by scope: build-scoped vars
  // become kaniko --build-arg flags; runtime-scoped vars never reach the
  // build (they're applied at deploy time). Decrypted here because the build
  // orchestrator lives in a separate package and shouldn't know the secret.
  const storedEnvVars = await listEnvVarsByProject(input.projectId);
  const buildEnvVars: Record<string, string> = {};
  for (const v of storedEnvVars) {
    if (scopeOf(v) === 'build') {
      buildEnvVars[v.key] = decrypt(v.encryptedValue);
    }
  }

  const sourceKind: ProjectSourceKind = input.sourceKind ?? 'git';
  const { jobName, imageTag } = await startBuild({
    deploymentId: input.deploymentId,
    projectId: input.projectId,
    framework: input.framework,
    engine: input.engine,
    engineVersion: input.engineVersion,
    sourceKind,
    // git source passes through unchanged; zip source ignores these fields
    // (build-orchestrator branches on sourceKind before reading them).
    gitSource: {
      provider: input.gitSource.provider,
      repo: input.gitSource.repo,
      branch: input.gitSource.branch,
    },
    // zip source: build the kaniko-fetchable URL from the projectId. The
    // GET /api/zip-uploads/:projectId endpoint serves the file.
    zipUrl: sourceKind === 'zip' ? zipUrlFor(input.projectId) : undefined,
    zipStripPrefix: sourceKind === 'zip' ? input.zipStripPrefix : undefined,
    gitSha: input.gitSha,
    buildEnvVars,
    customScripts: input.customScripts,
    buildScript: input.buildScript,
    installScript: input.installScript,
    startScript: input.startScript,
  });

  // Re-check status: a sibling deploy may have cancelled us while startBuild
  // was awaiting the k8s API. If we're no longer in 'queued' state, delete the
  // orphan job and bail without patching over the cancelled status.
  const latest = await getDeployment(input.deploymentId);
  if (!latest || latest.status !== 'queued') {
    if (jobName) {
      await deleteJob(BUILD_NAMESPACE, jobName).catch((err) =>
        console.error(`[build-pipeline] orphan-job cleanup for ${input.deploymentId}:`, err)
      );
    }
    console.log(
      `[build-pipeline] aborting triggerBuild for ${input.deploymentId}: status=${latest?.status ?? 'missing'}`
    );
    return;
  }

  await patchDeployment(input.deploymentId, {
    jobName,
    imageTag,
    status: 'building',
  });

  startBuildPolling(input.deploymentId, jobName, {
    projectId: input.projectId,
    slug: input.slug,
    sha: input.sha,
    triggeredBy: input.triggeredBy,
    framework: input.framework,
    imageTag,
    preview: input.preview,
    memoryMi: input.memoryMi,
    cpuM: input.cpuM,
  });
}

interface BuildContext {
  projectId: string;
  /** Project slug — used to derive the stable URL host. See TriggerBuildInput.slug. */
  slug: string;
  /** Deployment source sha — used to build the per-deploy URL. */
  sha: string;
  /** Triggering user's username — third segment of the per-deploy URL. */
  triggeredBy?: string;
  framework: string;
  imageTag: string;
  /** Set when this is a PR preview. Drives commit status reports. */
  preview?: PreviewContext;
  /**
   * Per-deploy memory/CPU caps, threaded into `startDeploy()` so the K8s
   * manifest carries explicit `resources.limits`. Optional for back-compat —
   * falls back to the platform default inside `triggerDeploy`. `null` =
   * unlimited.
   */
  memoryMi?: number | null;
  cpuM?: number | null;
}

function startBuildPolling(
  deploymentId: string,
  jobName: string,
  ctx: BuildContext
): void {
  if (activePollers.has(deploymentId)) return;

  const startedAt = Date.now();
  const interval = setInterval(async () => {
    try {
      const elapsed = Date.now() - startedAt;
      if (elapsed > MAX_BUILD_DURATION_MS) {
        await patchDeployment(deploymentId, {
          status: 'failed',
          errorMessage: `Build timed out after ${Math.round(MAX_BUILD_DURATION_MS / 60000)} min`,
          finishedAt: new Date().toISOString(),
        });
        if (ctx.preview) {
          await reportPreviewStatus(ctx.projectId, ctx.preview, 'failure', 'Build timed out');
        }
        await notify(ctx.projectId, 'build_failed', 'Build timed out');
        await deleteJob(BUILD_NAMESPACE, jobName).catch((err) =>
          console.error(`[build-pipeline] timeout cleanup for ${deploymentId}:`, err)
        );
        stopPolling(deploymentId);
        return;
      }

      const status = await getJobStatus(BUILD_NAMESPACE, jobName);
      if (!status) {
        // Re-check: cancel may have run between ticks and patched us to failed.
        // If so, don't overwrite — just stop polling.
        const cur = await getDeployment(deploymentId);
        if (cur && cur.status !== 'building') {
          stopPolling(deploymentId);
          return;
        }
        await patchDeployment(deploymentId, {
          status: 'failed',
          errorMessage: 'Build job disappeared',
          finishedAt: new Date().toISOString(),
        });
        if (ctx.preview) {
          await reportPreviewStatus(ctx.projectId, ctx.preview, 'failure', 'Build job disappeared');
        }
        await notify(ctx.projectId, 'build_failed', 'Build job disappeared');
        stopPolling(deploymentId);
        return;
      }

      // Same race check on the happy path — cancel may have run before this tick.
      const beforeTransition = await getDeployment(deploymentId);
      if (beforeTransition && beforeTransition.status !== 'building') {
        stopPolling(deploymentId);
        return;
      }

      if (status.phase === 'complete') {
        stopPolling(deploymentId);
        await triggerDeploy(deploymentId, ctx);
      } else if (status.phase === 'failed') {
        await patchDeployment(deploymentId, {
          status: 'failed',
          errorMessage: status.message ?? 'Build failed',
          finishedAt: new Date().toISOString(),
        });
        if (ctx.preview) {
          await reportPreviewStatus(ctx.projectId, ctx.preview, 'failure', 'Build failed');
        }
        await notify(ctx.projectId, 'build_failed', 'Build failed', {
          detail: status.message,
        });
        stopPolling(deploymentId);
      }
    } catch (err) {
      console.error(`[build-pipeline] poll error for ${deploymentId}:`, err);
    }
  }, POLL_INTERVAL_MS);

  activePollers.set(deploymentId, interval);
}

async function triggerDeploy(deploymentId: string, ctx: BuildContext): Promise<void> {
  try {
    // Bail if cancel ran between the build-complete tick and now. We're past
    // the poller so it can't catch us — check explicitly. The legitimate
    // pre-deploy states are 'building' (normal build → deploy flow) and
    // 'queued' (rollbacks skip the build phase and go straight to deploy).
    const before = await getDeployment(deploymentId);
    if (before && before.status !== 'building' && before.status !== 'queued') {
      console.log(`[build-pipeline] triggerDeploy skipped for ${deploymentId}: status=${before.status}`);
      return;
    }
    await patchDeployment(deploymentId, { status: 'deploying' });
    const storedEnvVars = await listEnvVarsByProject(ctx.projectId);
    // Only runtime-scoped vars reach the pod — build-scoped secrets are
    // stripped here so they can't leak via /proc/1/environ or `kubectl exec`.
    const envVars = Object.fromEntries(
      storedEnvVars
        .filter((v) => scopeOf(v) === 'runtime')
        .map((v) => [v.key, decrypt(v.encryptedValue)])
    );
    // Compute the per-deployment host segment `<short-sha>-<slug>-<username>`.
    // Priority for the username: ctx.triggeredBy (manual/CLI/zip deploys) →
    // deployment record's commitAuthor (webhook git deploys) → 'deploy'.
    // Resolving once here keeps the URL stable across poll ticks.
    const deploymentRecord = await getDeployment(deploymentId);
    const username = ctx.triggeredBy
      ?? deploymentRecord?.source.commitAuthor
      ?? undefined;
    const hostSegment = deploymentHostSegment({
      sha: ctx.sha,
      slug: ctx.slug,
      username,
    });
    const result = await startDeploy({
      deploymentId,
      projectId: ctx.projectId,
      framework: ctx.framework,
      imageTag: ctx.imageTag,
      envVars,
      host: hostSegment,
      // Pass through the per-deploy cap as-is — `null` (= unlimited) is a
      // legitimate value the gate resolved for this project. The undefined
      // check is a defensive fallback for older invocations that pre-date the
      // quota system; an explicit null must survive the trip.
      memoryMi: ctx.memoryMi !== undefined ? ctx.memoryMi : RUNTIME_RESOURCE_LIMITS.perDeployMemoryMi,
      cpuM: ctx.cpuM !== undefined ? ctx.cpuM : RUNTIME_RESOURCE_LIMITS.perDeployCpuM,
    });
    await patchDeployment(deploymentId, {
      k8sDeployment: result.k8sDeployment,
      url: result.url,
      previewHost: ctx.preview?.host,
    });
    startDeployPolling(deploymentId, result.k8sDeployment, result.url, ctx);
  } catch (err) {
    console.error('[build-pipeline] triggerDeploy error:', err);
    await patchDeployment(deploymentId, {
      status: 'failed',
      errorMessage: `Deploy failed: ${(err as Error).message}`,
      finishedAt: new Date().toISOString(),
    });
    if (ctx.preview) {
      await reportPreviewStatus(ctx.projectId, ctx.preview, 'failure', `Deploy failed: ${(err as Error).message}`);
    }
    await notify(ctx.projectId, 'deploy_failed', 'Deploy failed', {
      detail: (err as Error).message,
    });
    await autoRollbackFromFailure(deploymentId).catch((e) =>
      console.error(`[build-pipeline] autoRollback for ${deploymentId}:`, e)
    );
  }
}

export interface TriggerRollbackInput {
  deploymentId: string;
  projectId: string;
  /** Project slug — needed so triggerDeploy's BuildContext can promote the stable URL on ready. */
  slug: string;
  /** Source sha of the deployment being rolled back to (preserves original URL semantics). */
  sha: string;
  /** Username of the user initiating the rollback. */
  triggeredBy?: string;
  framework: string;
  imageTag: string;
  /** Per-deploy memory cap (MiB) — see TriggerBuildInput.memoryMi. `null` = unlimited. */
  memoryMi?: number | null;
  /** Per-deploy CPU cap (millicores) — see TriggerBuildInput.cpuM. `null` = unlimited. */
  cpuM?: number | null;
}

/**
 * Re-deploy using an existing built image (skips the build phase entirely).
 * Used by the "rollback" endpoint to promote a previous deployment.
 */
export async function triggerRollback(input: TriggerRollbackInput): Promise<void> {
  await triggerDeploy(input.deploymentId, {
    projectId: input.projectId,
    slug: input.slug,
    sha: input.sha,
    triggeredBy: input.triggeredBy,
    framework: input.framework,
    imageTag: input.imageTag,
    memoryMi: input.memoryMi,
    cpuM: input.cpuM,
  });
}

/**
 * When a fresh main-branch deploy fails, find the most recent ready main
 * deployment and re-deploy its image. Skips silently when no rollback target
 * exists (first-ever deploy), when the failed deploy is itself a rollback
 * (avoids infinite loops), or when the deploy is a preview (different
 * hostname — no shared ingress to recover).
 *
 * The new rollback deployment is marked with `autoRollbackFrom: <failedId>`
 * so the UI can distinguish it from a manual rollback.
 */
export async function autoRollbackFromFailure(failedDeploymentId: string): Promise<void> {
  const failed = await getDeployment(failedDeploymentId);
  if (!failed) return;
  // Never recurse: if this deploy was itself a rollback (auto or manual),
  // don't roll back again — something is fundamentally broken.
  if (failed.rolledBackFrom || failed.autoRollbackFrom) {
    console.log(
      `[auto-rollback] skipping for ${failedDeploymentId}: deployment is itself a rollback`
    );
    return;
  }
  // Previews are isolated per-PR — no main ingress to recover.
  if ((failed.kind ?? 'main') !== 'main') {
    console.log(
      `[auto-rollback] skipping for ${failedDeploymentId}: not a main-branch deploy (kind=${failed.kind ?? 'main'})`
    );
    return;
  }
  const candidates = await listReadyMainDeploymentsByProject(failed.projectId);
  const target = candidates.find((d) => d.id !== failedDeploymentId);
  if (!target || !target.imageTag) {
    console.log(
      `[auto-rollback] no previous ready deployment for project ${failed.projectId}; letting ${failedDeploymentId} stay failed`
    );
    return;
  }

  const rollback: Deployment = {
    id: crypto.randomUUID(),
    projectId: failed.projectId,
    framework: target.framework,
    source: {
      type: 'rollback',
      ref: target.id,
      sha: target.source.sha,
    },
    status: 'queued',
    kind: 'main',
    imageTag: target.imageTag,
    rolledBackFrom: failed.id,
    autoRollbackFrom: failed.id,
    createdAt: new Date().toISOString(),
  };
  await saveDeployment(rollback);

  // Cancel any other inflight main deploys (shouldn't normally exist, but
  // defends against the case where two deploys race and both fail).
  const cancelled = await cancelInflightForProject(failed.projectId, 'main', {
    excludeId: rollback.id,
  }).catch((err) => {
    console.error(`[auto-rollback] cancelInflight for ${rollback.id}:`, err);
    return 0;
  });
  if (cancelled > 0) {
    console.log(`[auto-rollback] cancelled ${cancelled} inflight deploys before ${rollback.id}`);
  }

  console.log(
    `[auto-rollback] recovering from ${failedDeploymentId} → rolling out ${target.imageTag} as ${rollback.id}`
  );
  triggerRollback({
    deploymentId: rollback.id,
    projectId: failed.projectId,
    slug: await resolveSlug(failed.projectId),
    // Reuse the target's sha so the rollback URL matches the original
    // deploy's URL semantics (same commit, just re-deployed).
    sha: target.source.sha,
    // Auto-rollback isn't user-triggered; leave triggeredBy undefined so
    // triggerDeploy falls back to commitAuthor on the new deployment record.
    framework: target.framework,
    imageTag: target.imageTag,
  }).catch(async (err) => {
    console.error(`[auto-rollback] triggerRollback failed for ${rollback.id}:`, err);
    await patchDeployment(rollback.id, {
      status: 'failed',
      errorMessage: `Auto-rollback failed: ${(err as Error).message}`,
      finishedAt: new Date().toISOString(),
    });
  });

  try {
    const stored = await getNotificationConfig(failed.projectId);
    if (stored && (stored.encryptedSlackUrl || stored.encryptedDiscordUrl)) {
      const { listProjects } = await import('./db/projects.ts');
      const projects = await listProjects();
      const project = projects.find((p) => p.id === failed.projectId);
      if (project) {
        await dispatchNotification(
          failed.projectId,
          decryptTargets(stored),
          {
            projectName: project.name,
            event: 'deploy_failed',
            title: `Auto-rollback triggered — recovering from ${failed.id.slice(0, 8)}`,
            detail: `Re-deploying image ${target.imageTag} (${target.id.slice(0, 8)})`,
          }
        );
      }
    }
  } catch (err) {
    console.warn(`[auto-rollback] notify failed for ${failed.projectId}:`, err);
  }
}

function startDeployPolling(
  deploymentId: string,
  k8sDeployment: string,
  url: string,
  ctx?: BuildContext
): void {
  if (activePollers.has(deploymentId)) return;

  const startedAt = Date.now();
  const interval = setInterval(async () => {
    try {
      const elapsed = Date.now() - startedAt;
      if (elapsed > MAX_DEPLOY_DURATION_MS) {
        await patchDeployment(deploymentId, {
          status: 'failed',
          errorMessage: `Deploy timed out after ${Math.round(MAX_DEPLOY_DURATION_MS / 60000)} min`,
          finishedAt: new Date().toISOString(),
        });
        if (ctx?.preview) {
          await reportPreviewStatus(ctx.projectId, ctx.preview, 'failure', 'Deploy timed out', url);
        }
        if (ctx) await notify(ctx.projectId, 'deploy_failed', 'Deploy timed out', { url });
        await teardownDeploy(deploymentId).catch((err) =>
          console.error(`[deploy-pipeline] timeout cleanup for ${deploymentId}:`, err)
        );
        await autoRollbackFromFailure(deploymentId).catch((err) =>
          console.error(`[deploy-pipeline] autoRollback for ${deploymentId}:`, err)
        );
        stopPolling(deploymentId);
        return;
      }

      const status = await getDeploymentStatus(APPS_NAMESPACE, k8sDeployment);
      if (!status) {
        await patchDeployment(deploymentId, {
          status: 'failed',
          errorMessage: 'App deployment disappeared',
          finishedAt: new Date().toISOString(),
        });
        if (ctx?.preview) {
          await reportPreviewStatus(ctx.projectId, ctx.preview, 'failure', 'App deployment disappeared', url);
        }
        if (ctx) await notify(ctx.projectId, 'deploy_failed', 'App deployment disappeared', { url });
        await autoRollbackFromFailure(deploymentId).catch((err) =>
          console.error(`[deploy-pipeline] autoRollback for ${deploymentId}:`, err)
        );
        stopPolling(deploymentId);
        return;
      }

      // Pod-level failure (CrashLoopBackOff, repeated restarts, etc.) — fail
      // fast instead of waiting for MAX_DEPLOY_DURATION_MS. Then auto-roll back
      // to the last ready main deploy if one exists.
      if (status.failed) {
        const reason = status.failureReason ?? 'Deploy failed';
        await patchDeployment(deploymentId, {
          status: 'failed',
          errorMessage: reason,
          finishedAt: new Date().toISOString(),
        });
        await teardownDeploy(deploymentId).catch((err) =>
          console.error(`[deploy-pipeline] pod-failure cleanup for ${deploymentId}:`, err)
        );
        if (ctx?.preview) {
          await reportPreviewStatus(ctx.projectId, ctx.preview, 'failure', reason, url);
        }
        if (ctx) await notify(ctx.projectId, 'deploy_failed', reason, { url, detail: reason });
        console.log(`[deploy-pipeline] ${deploymentId} failed fast: ${reason}`);
        await autoRollbackFromFailure(deploymentId).catch((err) =>
          console.error(`[deploy-pipeline] autoRollback for ${deploymentId}:`, err)
        );
        stopPolling(deploymentId);
        return;
      }

      if (status.ready) {
        await patchDeployment(deploymentId, {
          status: 'ready',
          url,
          finishedAt: new Date().toISOString(),
        });
        // Main-branch deploys (non-preview) also bind the project-stable URL
        // to this deployment. Preview deploys keep their ephemeral pr-<num>
        // URL and intentionally don't disturb the stable Service. Failures
        // here are logged, not thrown — a stable URL is a nice-to-have, not
        // a requirement for "deploy succeeded".
        if (ctx && !ctx.preview) {
          try {
            // Load the project so we can bake active custom-domain hostnames
            // into the stable Ingress on first creation. Subsequent adds/removes
            // go through the custom-domains route which patches the existing
            // Ingress; this read only matters for the very first deploy when
            // custom domains were attached before deploy succeeded.
            const { getProject } = await import('./db/projects.ts');
            const projectRecord = await getProject(ctx.projectId);
            const activeCustomHosts = (projectRecord?.customDomains ?? [])
              .filter((d) => d.status === 'active')
              .map((d) => d.hostname);
            await applyProjectStableRouting(
              ctx.projectId,
              ctx.slug,
              deploymentId,
              ctx.framework,
              activeCustomHosts
            );
          } catch (err) {
            console.error(
              `[deploy-pipeline] applyProjectStableRouting failed for ${ctx.projectId}:`,
              err
            );
          }
        }
        if (ctx?.preview) {
          await reportPreviewStatus(ctx.projectId, ctx.preview, 'success', 'Preview ready', url);
        }
        if (ctx) await notify(ctx.projectId, 'deploy_ready', 'Deployment ready', { url });
        stopPolling(deploymentId);
      }
    } catch (err) {
      console.error(`[deploy-pipeline] poll error for ${deploymentId}:`, err);
    }
  }, POLL_INTERVAL_MS);

  activePollers.set(deploymentId, interval);
}

export function stopPolling(deploymentId: string): void {
  const interval = activePollers.get(deploymentId);
  if (interval) {
    clearInterval(interval);
    activePollers.delete(deploymentId);
  }
}

/**
 * Cancel every inflight deployment for the project that matches the filter,
 * except `excludeId` (the freshly-created deployment). Each cancellation stops
 * the poller, deletes the k8s Deployment (+Service/Ingress/Secret via
 * teardownDeploy) and the build Job if any, then marks the row `failed` with
 * a "Superseded by <newId>" reason. All teardown errors are caught so one
 * missing resource doesn't block the rest. Returns the count cancelled.
 *
 * The kind+prNumber filter is intentional: main-branch deploys and preview
 * deploys for different PRs can coexist safely (different hostnames), so we
 * only cancel siblings that would contend for the same hostname/ingress.
 */
export async function cancelInflightForProject(
  projectId: string,
  kind: DeploymentKind,
  opts: { excludeId: string; prNumber?: number }
): Promise<number> {
  const inflight = await listInflightDeploymentsByProject(projectId);
  const targets = inflight.filter(
    (d) =>
      d.id !== opts.excludeId &&
      (d.kind ?? 'main') === kind &&
      (kind !== 'preview' || d.prNumber === opts.prNumber)
  );
  for (const d of targets) {
    await cancelDeploymentRecord(d, `Superseded by ${opts.excludeId}`);
    console.log(`[cancel] superseded deployment ${d.id} for project ${projectId}`);
  }
  return targets.length;
}

/**
 * Tear down a single deployment: stop poller, delete k8s Deployment
 * (+Service/Ingress/Secret), delete build Job, patch DB row to failed with
 * the given reason. Used by cancelInflightForProject (supersession) and the
 * explicit cancel endpoint (user action). Errors are caught per-step so a
 * missing k8s resource doesn't abort the rest.
 *
 * Caller is responsible for ensuring the deployment is currently inflight;
 * this function does not re-check status.
 */
export async function cancelDeploymentRecord(
  deployment: Deployment,
  reason: string
): Promise<Deployment> {
  stopPolling(deployment.id);
  if (deployment.k8sDeployment) {
    await teardownDeploy(deployment.id).catch((err) =>
      console.error(`[cancel] teardownDeploy ${deployment.id}:`, err)
    );
  }
  if (deployment.jobName) {
    await deleteJob(BUILD_NAMESPACE, deployment.jobName).catch((err) =>
      console.error(`[cancel] deleteJob ${deployment.jobName}:`, err)
    );
  }
  const updated = await patchDeployment(deployment.id, {
    status: 'failed',
    errorMessage: reason,
    finishedAt: new Date().toISOString(),
  });
  return updated ?? deployment;
}

/**
 * Stop all build/deploy pollers for a project's deployments. Call before
 * tearing down k8s objects during project deletion.
 */
export async function stopPollersForProject(projectId: string): Promise<string[]> {
  const all = await listDeployments();
  const stopped: string[] = [];
  for (const d of all) {
    if (d.projectId === projectId && activePollers.has(d.id)) {
      stopPolling(d.id);
      stopped.push(d.id);
    }
  }
  return stopped;
}

/**
 * Re-attach pollers to deployments left inflight by a server restart.
 * Called once on boot.
 */
export async function resumeInflightDeployments(): Promise<void> {
  const all = await listDeployments();
  for (const d of all) {
    if (d.status === 'building') {
      if (!d.jobName || !d.imageTag) {
        await patchDeployment(d.id, {
          status: 'failed',
          errorMessage: 'Build state lost during server restart',
          finishedAt: new Date().toISOString(),
        });
        continue;
      }
      startBuildPolling(d.id, d.jobName, {
        projectId: d.projectId,
        slug: await resolveSlug(d.projectId),
        sha: d.source.sha,
        triggeredBy: d.triggeredBy,
        framework: d.framework,
        imageTag: d.imageTag,
        preview: d.kind === 'preview' && d.previewHost && d.source.sha
          ? {
              host: d.previewHost,
              sha: d.source.sha,
              provider: await resolveProvider(d.projectId),
              repo: await resolveRepo(d.projectId),
            }
          : undefined,
      });
      console.log(`[build-pipeline] resumed build poller for ${d.id}`);
    } else if (d.status === 'deploying') {
      if (!d.k8sDeployment || !d.url) {
        await patchDeployment(d.id, {
          status: 'failed',
          errorMessage: 'Deploy state lost during server restart',
          finishedAt: new Date().toISOString(),
        });
        continue;
      }
      startDeployPolling(d.id, d.k8sDeployment, d.url, {
        projectId: d.projectId,
        slug: await resolveSlug(d.projectId),
        sha: d.source.sha,
        triggeredBy: d.triggeredBy,
        framework: d.framework,
        imageTag: d.imageTag ?? '',
        preview: d.kind === 'preview' && d.previewHost && d.source.sha
          ? {
              host: d.previewHost,
              sha: d.source.sha,
              provider: await resolveProvider(d.projectId),
              repo: await resolveRepo(d.projectId),
            }
          : undefined,
      });
      console.log(`[build-pipeline] resumed deploy poller for ${d.id}`);
    }
  }
}

// ----------------------------- Preview support -----------------------------

export interface TriggerPreviewBuildInput {
  deploymentId: string;
  projectId: string;
  /** Project slug — required by TriggerBuildInput. */
  slug: string;
  /** PR head sha — used as the `<short-sha>` segment of the preview URL. */
  sha: string;
  /** PR author username (when known) — third segment of the preview URL. */
  triggeredBy?: string;
  framework: string;
  engine?: Engine;
  /**
   * Engine version — threads through to startBuild for image-tag substitution.
   * Optional for back-compat; falls back to DEFAULT_ENGINE_VERSION[engine].
   */
  engineVersion?: string;
  gitSource: { provider: GitProvider; repo: string; branch: string };
  gitSha: string;
  prNumber: number;
  /** Per-deploy memory cap (MiB) — see TriggerBuildInput.memoryMi. `null` = unlimited. */
  memoryMi?: number | null;
  /** Per-deploy CPU cap (millicores) — see TriggerBuildInput.cpuM. `null` = unlimited. */
  cpuM?: number | null;
}

/**
 * Kick off a PR preview deployment. Sets the preview hostname, kicks off the
 * build (pinned to the PR sha), and emits an initial "pending" commit status
 * if the project has a VCS token configured.
 */
export async function triggerPreviewBuild(
  input: TriggerPreviewBuildInput
): Promise<void> {
  const host = previewHostname(input.prNumber);
  const preview: PreviewContext = {
    host,
    sha: input.gitSha,
    provider: input.gitSource.provider,
    repo: input.gitSource.repo,
  };
  await reportPreviewStatus(input.projectId, preview, 'pending', 'Building preview…');
  await triggerBuild({
    deploymentId: input.deploymentId,
    projectId: input.projectId,
    slug: input.slug,
    sha: input.sha,
    triggeredBy: input.triggeredBy,
    framework: input.framework,
    engine: input.engine,
    engineVersion: input.engineVersion,
    gitSource: input.gitSource,
    gitSha: input.gitSha,
    preview,
    memoryMi: input.memoryMi,
    cpuM: input.cpuM,
  });
}

/**
 * Tear down all preview deployments for a project + PR number. Called when the
 * PR closes. Idempotent — safe to call when no preview exists.
 */
export async function triggerPreviewCleanup(
  projectId: string,
  prNumber: number
): Promise<number> {
  const all = await listDeployments();
  const targets = all.filter(
    (d) =>
      d.projectId === projectId &&
      d.kind === 'preview' &&
      d.prNumber === prNumber &&
      d.status !== 'destroyed'
  );
  for (const d of targets) {
    stopPolling(d.id);
    if (d.k8sDeployment) {
      await teardownDeploy(d.id).catch((err) =>
        console.error(`[preview] teardown for ${d.id}:`, err)
      );
    }
    await patchDeployment(d.id, {
      status: 'destroyed',
      destroyedAt: new Date().toISOString(),
    });
    console.log(`[preview] destroyed deployment ${d.id} for PR #${prNumber}`);
  }
  return targets.length;
}

// ----- helpers used by both boot-resume and triggerPreviewBuild -----

async function resolveProvider(projectId: string): Promise<GitProvider> {
  const { listProjects } = await import('./db/projects.ts');
  const projects = await listProjects();
  return projects.find((p) => p.id === projectId)?.gitSource.provider ?? 'github';
}

async function resolveRepo(projectId: string): Promise<string> {
  const { listProjects } = await import('./db/projects.ts');
  const projects = await listProjects();
  return projects.find((p) => p.id === projectId)?.gitSource.repo ?? '';
}

/**
 * Look up a project's slug. Falls back to the projectId for legacy projects
 * that haven't been backfilled yet (defensive — boot-resume runs before
 * backfill completes on first restart after the slug rollout, and a missing
 * slug there shouldn't crash the deploy poller).
 */
async function resolveSlug(projectId: string): Promise<string> {
  const { listProjects } = await import('./db/projects.ts');
  const projects = await listProjects();
  const project = projects.find((p) => p.id === projectId);
  return project?.slug ?? projectId;
}
