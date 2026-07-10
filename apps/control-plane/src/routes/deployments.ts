import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  Deployment,
  DeploymentListResponse,
  CreateDeploymentResponse,
  ApiError,
  Project,
  PullRequestEvent,
} from '@web-deploy/shared-types';
import { listProjects, getProject } from '../db/projects.ts';
import {
  listDeploymentsByProjectPaged,
  getDeployment,
  saveDeployment,
  patchDeployment,
  deleteDeployment,
} from '../db/deployments.ts';
import { triggerBuild, triggerRollback, triggerPreviewBuild, cancelInflightForProject, cancelDeploymentRecord, stopPolling } from '../build-pipeline.ts';
import { friendlyBuildError } from '../build-errors.ts';
import { teardownDeploy } from '@web-deploy/deploy-orchestrator';
import { deleteImageTag } from '@web-deploy/build-orchestrator';
import { deleteJob } from '@web-deploy/k8s-client';
import {
  requireAuth,
  requirePatScope,
  requireProjectAccess,
} from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import {
  QuotaExceededError,
  checkDeployQuota,
  resolvePerDeployCaps,
} from '../quotas/check.ts';
import { getUser } from '../db/users.ts';

function notFound(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'not_found', message };
  ctx.res.json(err, 404);
}

function badRequest(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'bad_request', message };
  ctx.res.json(err, 400);
}

/**
 * Run the deploy-time quota gate for a project's owner. Throws
 * `QuotaExceededError` (which route handlers catch → 402) if any check fails,
 * otherwise returns the resolved per-deploy memory/CPU caps so the caller can
 * thread them into `triggerBuild`. Project owner attribution: collaborators
 * deploying to someone else's project spend the OWNER's quota, matching how
 * the rest of the platform thinks about project ownership.
 *
 * Per-project limits model: the gate now resolves limits via
 * `getEffectiveProjectLimits(project, owner)` (three-tier: project override →
 * owner override → platform default). Memory/CPU/disk/count are scoped to
 * THIS project only; network stays user-scoped (CF attribution).
 *
 * Projects without an ownerId or whose owner record is gone skip the check
 * but still return the resolved caps — the deploy proceeds with whatever
 * `resources.limits` (or absence thereof) the platform default dictates,
 * including `null` (= unlimited) when the env unset path is in effect.
 */
async function enforceQuota(
  project: Project
): Promise<{ memoryMi: number | null; cpuM: number | null }> {
  if (!project.ownerId) return resolvePerDeployCaps(project);
  const owner = await getUser(project.ownerId);
  if (!owner) return resolvePerDeployCaps(project);
  const caps = await resolvePerDeployCaps(project);
  const result = await checkDeployQuota(project, owner, caps.memoryMi, caps.cpuM);
  if (!result.ok) throw new QuotaExceededError(result);
  return caps;
}

/**
 * Create a queued git-sourced deployment for a project, save it, and trigger
 * the build pipeline. Shared by the manual /deployments endpoint and the
 * webhook handler. Pass `sha` to pin to a specific commit, or 'HEAD' to let
 * the builder resolve the branch tip.
 */
export async function createGitDeployment(
  project: Project,
  sha: string,
  source: Deployment['source']['type'] = 'git',
  /** Optional commit metadata captured from the webhook push payload. */
  meta?: { commitMessage?: string; commitAuthor?: string },
  /** Username of the triggering user (manual/CLI deploys). Absent for webhook deploys. */
  triggeredBy?: string
): Promise<Deployment> {
  // Quota gate — runs before we touch the deployments DB so a rejected deploy
  // leaves no row behind. Throws QuotaExceededError on reject; the route
  // handler catches it and returns 402. Webhook call sites let the error
  // propagate to their catch, which logs it (no row to mark failed). Either
  // way, the per-deploy caps come back and get threaded into triggerBuild so
  // the K8s manifest gets explicit resources.limits.
  const caps = await enforceQuota(project);

  const deployment: Deployment = {
    id: crypto.randomUUID(),
    projectId: project.id,
    framework: project.framework,
    source: {
      type: source,
      ref: project.gitSource.branch,
      sha,
      ...(meta?.commitMessage ? { commitMessage: meta.commitMessage } : {}),
      ...(meta?.commitAuthor ? { commitAuthor: meta.commitAuthor } : {}),
    },
    status: 'queued',
    // Persist the triggering username on the deployment record so the URL
    // builder can recover it during boot-resume and the audit log shows who
    // kicked off the deploy.
    ...(triggeredBy ? { triggeredBy } : {}),
    createdAt: new Date().toISOString(),
  };
  await saveDeployment(deployment);

  // Cancel any other inflight MAIN-branch deploys for the project so the new
  // one doesn't race against them (preview deploys for other PRs are left
  // alone — they use different hostnames).
  const cancelled = await cancelInflightForProject(project.id, 'main', {
    excludeId: deployment.id,
  }).catch((err) => {
    console.error(`[deployments] cancelInflightForProject for ${deployment.id}:`, err);
    return 0;
  });
  if (cancelled > 0) {
    console.log(`[deployments] cancelled ${cancelled} inflight deployment(s) before ${deployment.id}`);
  }

  triggerBuild({
    deploymentId: deployment.id,
    projectId: project.id,
    slug: project.slug,
    sha,
    triggeredBy,
    framework: project.framework,
    engine: project.engine,
    engineVersion: project.engineVersion,
    sourceKind: project.sourceKind ?? 'git',
    gitSource: project.gitSource,
    // Forward the user's script picks so the Dockerfile uses the chosen
    // install + build + start scripts (and any customScripts override).
    // Git-clone projects created via the new "Verify URL" flow store these
    // at create time; legacy git projects (GitHub OAuth, older installs)
    // have them undefined, which the build pipeline treats as "use the
    // package.json defaults" — no behavior change for those.
    customScripts: project.customScripts,
    installScript: project.installScript,
    buildScript: project.buildScript,
    startScript: project.startScript,
    // Per-deploy resource caps from the project owner's effective limits.
    memoryMi: caps.memoryMi,
    cpuM: caps.cpuM,
  }).catch(async (err) => {
    console.error(`[deployments] triggerBuild failed for ${deployment.id}:`, err);
    await patchDeployment(deployment.id, {
      status: 'failed',
      errorMessage: friendlyBuildError(err).message,
      finishedAt: new Date().toISOString(),
    });
  });

  return deployment;
}

/**
 * Create a queued zip-sourced deployment for a project (sourceKind='zip').
 * Used both at initial creation (the upload-zip endpoint kicks off the first
 * build via this helper) and on re-upload (POST /api/projects/:id/reupload-zip).
 *
 * `source.sha` carries a synthetic marker ('zip-<uploadedAt>') so the audit
 * log + deployment list can distinguish zip deploys from git ones at a glance.
 */
export async function createZipDeployment(
  project: Project,
  /** Username of the uploading user. Persisted on the deployment record. */
  triggeredBy?: string
): Promise<Deployment> {
  // Quota gate — same as git deploys. Throws QuotaExceededError on reject,
  // which the upload route catches and surfaces as 402 to the dashboard.
  const caps = await enforceQuota(project);

  const uploadedAt = project.zipUploadedAt ?? new Date().toISOString();
  const deployment: Deployment = {
    id: crypto.randomUUID(),
    projectId: project.id,
    framework: project.framework,
    source: {
      type: 'manual',
      ref: `zip@${uploadedAt}`,
      sha: `zip-${uploadedAt}`,
    },
    status: 'queued',
    ...(triggeredBy ? { triggeredBy } : {}),
    createdAt: new Date().toISOString(),
  };
  await saveDeployment(deployment);

  // Same cancel-inflight semantics as git deploys: only one main deploy per
  // project should be in flight at a time (they'd contend for the same
  // hostname/ingress). Preview deploys for other PRs are isolated.
  const cancelled = await cancelInflightForProject(project.id, 'main', {
    excludeId: deployment.id,
  }).catch((err) => {
    console.error(`[deployments] cancelInflightForProject (zip) for ${deployment.id}:`, err);
    return 0;
  });
  if (cancelled > 0) {
    console.log(`[deployments] cancelled ${cancelled} inflight deployment(s) before ${deployment.id} (zip)`);
  }

  triggerBuild({
    deploymentId: deployment.id,
    projectId: project.id,
    slug: project.slug,
    sha: `zip-${uploadedAt}`,
    triggeredBy,
    framework: project.framework,
    engine: project.engine,
    sourceKind: 'zip',
    // gitSource is required by TriggerBuildInput shape but unused for zip
    // builds; pass the project's stored value (may be empty for zip-only
    // projects) so the type checks.
    gitSource: project.gitSource,
    // Forward the project's stored strip prefix so the init container
    // knows where to find package.json relative to the zip root.
    zipStripPrefix: project.zipStripPrefix ?? '',
    // Forward the user's script picks so the Dockerfile uses the chosen
    // install + build + start scripts (and any customScripts override).
    customScripts: project.customScripts,
    installScript: project.installScript,
    buildScript: project.buildScript,
    startScript: project.startScript,
    // Per-deploy resource caps from the project owner's effective limits.
    memoryMi: caps.memoryMi,
    cpuM: caps.cpuM,
  }).catch(async (err) => {
    console.error(`[deployments] triggerBuild (zip) failed for ${deployment.id}:`, err);
    await patchDeployment(deployment.id, {
      status: 'failed',
      errorMessage: friendlyBuildError(err).message,
      finishedAt: new Date().toISOString(),
    });
  });

  return deployment;
}

/**
 * Create a PR preview deployment. The deployment is pinned to the PR head sha
 * and emits commit-status reports through the lifecycle. The preview URL
 * follows the standard per-deploy format (`<sha>-<slug>-<user>.<base>`).
 */
export async function createPreviewDeployment(
  project: Project,
  event: PullRequestEvent
): Promise<Deployment> {
  const deployment: Deployment = {
    id: crypto.randomUUID(),
    projectId: project.id,
    framework: project.framework,
    source: {
      type: 'git',
      ref: event.sourceBranch ?? project.gitSource.branch,
      sha: event.sha,
    },
    status: 'queued',
    kind: 'preview',
    prNumber: event.prNumber,
    prTitle: event.title,
    prUrl: event.url,
    // Kept for back-compat with cancelInflightForProject's PR matching and
    // the dashboard's "PR #N" badge. Not used as the URL host anymore.
    previewHost: `pr-${event.prNumber}`,
    createdAt: new Date().toISOString(),
  };
  await saveDeployment(deployment);

  // Cancel any other inflight preview deploys for the SAME PR — they'd race
  // for the project+sha-scoped ingress. Other PRs' previews are isolated.
  const cancelled = await cancelInflightForProject(project.id, 'preview', {
    excludeId: deployment.id,
    prNumber: event.prNumber,
  }).catch((err) => {
    console.error(`[deployments] cancelInflightForProject (preview) for ${deployment.id}:`, err);
    return 0;
  });
  if (cancelled > 0) {
    console.log(`[deployments] cancelled ${cancelled} inflight preview(s) before ${deployment.id}`);
  }

  triggerPreviewBuild({
    deploymentId: deployment.id,
    projectId: project.id,
    slug: project.slug,
    sha: event.sha,
    // PR webhook doesn't carry the system username; triggerDeploy falls
    // back to commitAuthor (resolved from the deployment record's source
    // once the git checkout happens) or 'deploy'.
    framework: project.framework,
    engine: project.engine,
    engineVersion: project.engineVersion,
    gitSource: project.gitSource,
    gitSha: event.sha,
    prNumber: event.prNumber,
  }).catch(async (err) => {
    console.error(`[deployments] triggerPreviewBuild failed for ${deployment.id}:`, err);
    await patchDeployment(deployment.id, {
      status: 'failed',
      errorMessage: friendlyBuildError(err).message,
      finishedAt: new Date().toISOString(),
    });
  });

  return deployment;
}

export function registerDeploymentRoutes(api: ServerRouter): void {
  api.get('/api/projects/:id/deployments', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'viewer');
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    const url = new URL(ctx.req.url ?? '', 'http://localhost');
    const limitStr = url.searchParams.get('limit') ?? undefined;
    const cursor = url.searchParams.get('cursor') ?? undefined;
    let limit: number | undefined;
    if (limitStr !== undefined) {
      const n = Number(limitStr);
      if (!Number.isFinite(n) || n <= 0) {
        badRequest(ctx, 'limit must be a positive number');
        return;
      }
      limit = n;
    }
    if (cursor !== undefined && Number.isNaN(Date.parse(cursor))) {
      badRequest(ctx, 'cursor must be an ISO 8601 timestamp');
      return;
    }
    const page = await listDeploymentsByProjectPaged(id, { limit, cursor });
    const response: DeploymentListResponse = {
      deployments: page.deployments,
      nextCursor: page.nextCursor,
    };
    ctx.res.json(response);
  });

  api.post('/api/projects/:id/deployments', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'deploy')) return;
    const project = await getProject(id);
    if (!project) {
      notFound(ctx, `project ${id} not found`);
      return;
    }

    let deployment: Deployment;
    try {
      deployment = await createGitDeployment(
        project,
        'HEAD',
        'manual',
        undefined,
        user.username
      );
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        // 402 carries the structured result so the dashboard can render the
        // exact "you're using X of Y, ask an admin to raise the limit" copy.
        ctx.res.json({ error: 'quota_exceeded', ...err.result }, 402);
        return;
      }
      throw err;
    }
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'deployment.create',
      projectId: id,
      targetResourceId: deployment.id,
      metadata: { source: 'manual', sha: 'HEAD' },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] deployment.create:', err));
    const response: CreateDeploymentResponse = { deployment };
    ctx.res.json(response, 201);
  });

  api.post(
    '/api/projects/:id/deployments/:depId/rollback',
    async (ctx: ServerRouteContext) => {
      const projectId = ctx.params.id as string;
      const user = await requireProjectAccess(ctx, projectId, 'collaborator');
      if (!user) return;
      if (!requirePatScope(ctx, 'deploy')) return;
      const sourceDepId = ctx.params.depId as string;
      const source = await getDeployment(sourceDepId);
      if (!source || source.projectId !== projectId) {
        notFound(ctx, `deployment ${sourceDepId} not found`);
        return;
      }
      if (source.status !== 'ready') {
        badRequest(ctx, `only ready deployments can be rolled back (current: ${source.status})`);
        return;
      }
      if (!source.imageTag) {
        badRequest(ctx, 'source deployment has no imageTag');
        return;
      }

      // Look up project to get its slug — needed so the rollback's polling
      // context can re-promote the stable URL when the rollback deploy goes ready.
      const project = await getProject(projectId);
      if (!project) {
        notFound(ctx, `project ${projectId} not found`);
        return;
      }

      // Quota gate — same as a fresh deploy. Rollback creates a new k8s
      // Deployment (not a pod-swap), so it consumes the owner's quota while
      // both the old and new pods exist. Throws QuotaExceededError on reject.
      let caps: { memoryMi: number | null; cpuM: number | null };
      try {
        caps = await enforceQuota(project);
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          ctx.res.json({ error: 'quota_exceeded', ...err.result }, 402);
          return;
        }
        throw err;
      }
      const deployment: Deployment = {
        id: crypto.randomUUID(),
        projectId,
        framework: source.framework,
        source: {
          type: 'rollback',
          ref: source.id,
          sha: source.source.sha,
        },
        status: 'queued',
        imageTag: source.imageTag,
        rolledBackFrom: source.id,
        triggeredBy: user.username,
        createdAt: new Date().toISOString(),
      };
      await saveDeployment(deployment);

      // Rollback creates a fresh main-branch deployment; cancel any inflight
      // main-branch deploys so they don't race for the ingress.
      const cancelled = await cancelInflightForProject(projectId, 'main', {
        excludeId: deployment.id,
      }).catch((err) => {
        console.error(`[deployments] cancelInflightForProject (rollback) for ${deployment.id}:`, err);
        return 0;
      });
      if (cancelled > 0) {
        console.log(`[deployments] cancelled ${cancelled} inflight deployment(s) before rollback ${deployment.id}`);
      }

      triggerRollback({
        deploymentId: deployment.id,
        projectId,
        slug: project.slug,
        // Reuse the source's sha so the rollback URL reflects the commit
        // being rolled back to (not the rollback deployment's own id).
        sha: source.source.sha,
        triggeredBy: user.username,
        framework: source.framework,
        imageTag: source.imageTag,
        // Per-deploy resource caps from the project owner's effective limits.
        memoryMi: caps.memoryMi,
        cpuM: caps.cpuM,
      }).catch(async (err) => {
        console.error(`[deployments] triggerRollback failed for ${deployment.id}:`, err);
        await patchDeployment(deployment.id, {
          status: 'failed',
          errorMessage: friendlyBuildError(err).message,
          finishedAt: new Date().toISOString(),
        });
      });

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'deployment.rollback',
        projectId,
        targetResourceId: deployment.id,
        metadata: { rolledBackFrom: source.id },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] deployment.rollback:', err));

      const response: CreateDeploymentResponse = { deployment };
      ctx.res.json(response, 201);
    }
  );

  api.get('/api/deployments/:id', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    const id = ctx.params.id as string;
    const deployment = await getDeployment(id);
    if (!deployment) {
      notFound(ctx, `deployment ${id} not found`);
      return;
    }
    // Deployment-scoped route (no projectId in the URL) — re-check access via
    // the deployment's owning project.
    const accessUser = await requireProjectAccess(
      ctx,
      deployment.projectId,
      'viewer'
    );
    if (!accessUser) return;
    ctx.res.json(deployment);
  });

  // POST /api/deployments/:id/cancel — user-initiated cancel of an inflight
  // deployment. Stops poller, tears down k8s + build job, marks row as failed
  // with reason "Cancelled by user".
  api.post('/api/deployments/:id/cancel', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    const id = ctx.params.id as string;
    const deployment = await getDeployment(id);
    if (!deployment) {
      notFound(ctx, `deployment ${id} not found`);
      return;
    }
    const accessUser = await requireProjectAccess(
      ctx,
      deployment.projectId,
      'collaborator'
    );
    if (!accessUser) return;
    if (!requirePatScope(ctx, 'deploy')) return;
    const inflight = deployment.status === 'queued' || deployment.status === 'building' || deployment.status === 'deploying';
    if (!inflight) {
      badRequest(ctx, `deployment is not inflight (current status: ${deployment.status})`);
      return;
    }
    const updated = await cancelDeploymentRecord(deployment, 'Cancelled by user');
    void appendEvent({
      actorUserId: accessUser.id,
      actorUsername: accessUser.username,
      action: 'deployment.cancel',
      projectId: deployment.projectId,
      targetResourceId: id,
      metadata: { fromStatus: deployment.status },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] deployment.cancel:', err));
    console.log(`[deployments] cancelled ${id} by user request`);
    ctx.res.json(updated);
  });

  // POST /api/projects/:id/deployments/:depId/retry — re-run a failed
  // deployment. Creates a fresh deployment with the same source info; for
  // previews, restores prNumber/sha/title/url and uses the preview host.
  api.post(
    '/api/projects/:id/deployments/:depId/retry',
    async (ctx: ServerRouteContext) => {
      const projectId = ctx.params.id as string;
      const user = await requireProjectAccess(ctx, projectId, 'collaborator');
      if (!user) return;
      if (!requirePatScope(ctx, 'deploy')) return;
      const sourceDepId = ctx.params.depId as string;
      const source = await getDeployment(sourceDepId);
      if (!source || source.projectId !== projectId) {
        notFound(ctx, `deployment ${sourceDepId} not found`);
        return;
      }
      if (source.status !== 'failed') {
        badRequest(ctx, `only failed deployments can be retried (current: ${source.status})`);
        return;
      }

      const project = await getProject(projectId);
      if (!project) {
        notFound(ctx, `project ${projectId} not found`);
        return;
      }

      if (source.kind === 'preview' && source.prNumber !== undefined) {
        // Re-create as a preview deployment pinned to the same sha.
        const event: PullRequestEvent = {
          provider: project.gitSource.provider,
          action: 'synchronize',
          prNumber: source.prNumber,
          sha: source.source.sha,
          title: source.prTitle ?? `Retry of ${source.id}`,
          url: source.prUrl ?? '',
        };
        const redone = await createPreviewDeployment(project, event);
        void appendEvent({
          actorUserId: user.id,
          actorUsername: user.username,
          action: 'deployment.retry',
          projectId,
          targetResourceId: redone.id,
          metadata: { retriedFrom: source.id, kind: 'preview', prNumber: source.prNumber },
          ipAddress: clientIp(ctx.req),
        }).catch((err) => console.error('[audit] deployment.retry:', err));
        const response: CreateDeploymentResponse = { deployment: redone };
        ctx.res.json(response, 201);
        return;
      }

      // Main deploy: re-create with the same source semantics as the original.
      // For zip-sourced projects, route through createZipDeployment so the
      // build job gets sourceKind='zip' + the project's stored zipStripPrefix
      // (createGitDeployment would emit a git-style init script that ignores
      // both, and the kaniko build would fail with package.json ENOENT when
      // the zip wraps a top-level directory). For git projects, re-create
      // pinned to the same sha if we still know it, else 'HEAD'.
      let redone: Deployment;
      let retrySha: string;
      try {
        if ((project.sourceKind ?? 'git') === 'zip') {
          redone = await createZipDeployment(project, user.username);
          retrySha = 'zip';
        } else {
          retrySha = source.source.sha && source.source.sha !== 'HEAD' ? source.source.sha : 'HEAD';
          redone = await createGitDeployment(
            project,
            retrySha,
            'manual',
            undefined,
            user.username
          );
        }
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          ctx.res.json({ error: 'quota_exceeded', ...err.result }, 402);
          return;
        }
        throw err;
      }
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'deployment.retry',
        projectId,
        targetResourceId: redone.id,
        metadata: { retriedFrom: source.id, kind: 'main', sha: retrySha },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] deployment.retry:', err));
      const response: CreateDeploymentResponse = { deployment: redone };
      ctx.res.json(response, 201);
    }
  );

  // DELETE /api/projects/:id/deployments/:depId — remove a single deployment.
  // Tears down k8s (Deployment + Service + Ingress + env Secret), cancels any
  // inflight build Job, deletes the Harbor image tag, then drops the row from
  // the DB. Idempotent: re-DELETE on a already-gone deployment returns 404
  // (matching REST conventions for resource-vanishes-between-GET-and-DELETE).
  //
  // Owner-only because this is destructive and irreversible — collaborators
  // can still Cancel / Retry / Rollback through their dedicated endpoints,
  // which don't drop the audit trail.
  //
  // Edge case: deleting the currently-active main deployment leaves the
  // project-stable Service pointing at a non-existent deployment → 503 until
  // the user clicks Deploy (creates a new main deploy) or Rollback on an
  // older ready deploy. We don't auto-rollback here because the user might
  // be intentionally starting fresh; the deploy button is one click away.
  api.delete(
    '/api/projects/:id/deployments/:depId',
    async (ctx: ServerRouteContext) => {
      const projectId = ctx.params.id as string;
      const user = await requireProjectAccess(ctx, projectId, 'owner');
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;
      const depId = ctx.params.depId as string;
      const deployment = await getDeployment(depId);
      if (!deployment || deployment.projectId !== projectId) {
        notFound(ctx, `deployment ${depId} not found`);
        return;
      }

      const BUILD_NAMESPACE = process.env.BUILD_NAMESPACE ?? 'web-deploy-build';

      // Stop any inflight poller first so it doesn't try to read k8s state
      // after we've torn the resources down.
      stopPolling(depId);

      // Tear down k8s workloads (idempotent — deleteIngress/Service/etc.
      // return null on 404). Skip if the deployment never reached k8s (e.g.
      // failed at build stage with no k8sDeployment recorded).
      if (deployment.k8sDeployment) {
        await teardownDeploy(depId).catch((err) =>
          console.error(`[deployments] teardownDeploy ${depId}:`, err)
        );
      }
      // Cancel the build Job if it exists. deleteJob is idempotent.
      if (deployment.jobName) {
        await deleteJob(BUILD_NAMESPACE, deployment.jobName).catch((err) =>
          console.error(`[deployments] deleteJob ${deployment.jobName}:`, err)
        );
      }
      // Drop the Harbor image tag (one specific deployment's image, not the
      // whole repo). Idempotent — 404 means the tag was never pushed or
      // already removed by Harbor GC. Track the outcome AND the error message
      // so a broken Harbor (wrong HARBOR_API_URL, TLS trust issue, transient
      // network drop) shows up in the audit log with enough info to diagnose
      // — silent failures here used to mask real config bugs.
      let imageDeleted = false;
      let imageDeleteError: string | undefined;
      if (deployment.imageTag) {
        await deleteImageTag(projectId, depId)
          .then(() => {
            imageDeleted = true;
          })
          .catch((err) => {
            // Cause chain (e.g. fetch's underlying TLS / connect error) often
            // has the real diagnostic — surface it. Cap at 240 chars so a
            // noisy Harbor response body can't blow up the audit row.
            const cause = (err as { cause?: { message?: string } }).cause?.message;
            imageDeleteError = [err.message, cause].filter(Boolean).join(' / ').slice(0, 240);
            console.error(
              `[deployments] deleteImageTag ${projectId}/${depId}:`,
              err,
              cause ? `(cause: ${cause})` : ''
            );
          });
      }

      // Drop the deployment row from the DB. Idempotent.
      await deleteDeployment(depId);

      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'deployment.delete',
        projectId,
        targetResourceId: depId,
        metadata: {
          status: deployment.status,
          kind: deployment.kind ?? 'main',
          hadK8s: Boolean(deployment.k8sDeployment),
          hadJob: Boolean(deployment.jobName),
          hadImage: Boolean(deployment.imageTag),
          imageDeleted,
          ...(imageDeleteError ? { imageDeleteError } : {}),
        },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] deployment.delete:', err));
      console.log(
        `[deployments] deleted ${depId} (was ${deployment.status}` +
          (deployment.imageTag ? `, imageDeleted=${imageDeleted}` : '') +
          (imageDeleteError ? `, error=${imageDeleteError}` : '') +
          ')'
      );

      ctx.res.writeHead(204);
      ctx.res.end();
    }
  );
}
