import { type ServerRouter, type ServerRouteContext } from 'elit/server';
import type { Project, ProjectListResponse, ProjectUpdateRequest, ApiError, Engine } from '@web-deploy/shared-types';
import { listProjects, saveProjects } from '../db/projects.ts';
import {
  requireAuth,
  requirePatScope,
  requireProjectAccess,
  visibleProjectIds,
} from '../auth/authorize.ts';
import { addMember } from '../db/project-members.ts';
import { removeAllMembersForProject } from '../db/project-members.ts';
import { removePendingForProject } from '../db/invitations.ts';
import { generateWebhookSecret } from '../webhooks/verify.ts';
import { listDeploymentsByProject, deleteDeploymentsByProject } from '../db/deployments.ts';
import { deleteEnvVarsByProject } from '../db/env-vars.ts';
import { deleteDomainsByProject } from '../db/domains.ts';
import { deleteVcsToken } from '../db/vcs-tokens.ts';
import { deleteNotificationConfig } from '../db/notifications.ts';
import { stopPollersForProject } from '../build-pipeline.ts';
import { createZipDeployment } from './deployments.ts';
import { teardownDeploy } from '@web-deploy/deploy-orchestrator';
import { deleteJob, deleteCertificate } from '@web-deploy/k8s-client';
import { certNameFor } from '../domain-pipeline.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import { config } from '../config.ts';
import { saveZip, deleteZip } from '../uploads/storage.ts';

function badRequest(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'bad_request', message };
  ctx.res.json(body, 400);
}

function notFound(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'not_found', message };
  ctx.res.json(err, 404);
}

const ALLOWED_FRAMEWORKS = ['static', 'next', 'vite', 'elit'];
const ALLOWED_ENGINES: Engine[] = ['node', 'deno', 'bun'];

/**
 * True if `raw` is a valid Engine string (case-insensitive). Used by both
 * POST and PATCH validation so casing rules stay uniform.
 */
function isValidEngine(raw: unknown): boolean {
  return typeof raw === 'string' && (ALLOWED_ENGINES as string[]).includes(raw.toLowerCase());
}

/**
 * Validate a ProjectUpdateRequest. Returns an error message string on failure,
 * or null on success. Only fields present in the body are checked. Provider
 * is intentionally not mutable.
 */
function validateUpdate(body: ProjectUpdateRequest | undefined): string | null {
  if (!body || typeof body !== 'object') return 'request body required';
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) return 'name must be a non-empty string';
  }
  if (body.framework !== undefined) {
    if (!ALLOWED_FRAMEWORKS.includes(body.framework)) {
      return `framework must be one of: ${ALLOWED_FRAMEWORKS.join(', ')}`;
    }
  }
  if (body.engine !== undefined && !isValidEngine(body.engine)) {
    return `engine must be one of: ${ALLOWED_ENGINES.join(', ')}`;
  }
  if (body.branch !== undefined) {
    if (typeof body.branch !== 'string' || !body.branch.trim()) return 'branch must be a non-empty string';
  }
  if (body.repo !== undefined) {
    if (typeof body.repo !== 'string' || !body.repo.trim()) return 'repo must be a non-empty string';
  }
  const keys = Object.keys(body);
  for (const k of keys) {
    if (!['name', 'framework', 'engine', 'branch', 'repo'].includes(k)) {
      return `unknown field "${k}" — only name, framework, engine, branch, repo are mutable`;
    }
  }
  return null;
}

export function registerProjectRoutes(api: ServerRouter): void {
  api.get('/api/projects', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    const all = await listProjects();
    const view = await visibleProjectIds(user);
    // view.all is true for admins (see all projects, including unowned
    // legacy ones). Otherwise filter to projects the user owns or has been
    // added to as a member.
    const projects = view.all
      ? all
      : all.filter(
          (p) =>
            view.ids?.has(p.id) ||
            (p.ownerId ? p.ownerId === user.id : false)
        );
    const response: ProjectListResponse = { projects };
    ctx.res.json(response);
  });

  api.post('/api/projects', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const body = ctx.body as Partial<Project> | undefined;
    if (!body?.name) {
      badRequest(ctx, 'name is required');
      return;
    }
    // Framework is optional now — new projects default to 'auto', which the
    // build orchestrator routes to a universal engine-based Dockerfile. We
    // still accept explicit framework values (static/vite/elit/next) for
    // back-compat with older API callers and the project Settings page,
    // which lets users hand-edit the framework field on existing projects.
    const framework: string = body.framework?.trim() || 'auto';
    // Engine optional — defaults to 'node' if omitted or invalid. We accept
    // case-insensitively so 'Bun' / 'DENO' / 'Node' from UI typos don't 400.
    // We don't early-return on invalid engine here (unlike PATCH's validateUpdate)
    // because creating with a bad engine should still succeed with the fallback;
    // the UI constrains the choice to a dropdown so this is defense-in-depth.
    const engine: Engine =
      body.engine && isValidEngine(body.engine)
        ? (body.engine as string).toLowerCase() as Engine
        : 'node';
    const projects = await listProjects();
    const project: Project = {
      id: crypto.randomUUID(),
      name: body.name,
      framework,
      engine,
      gitSource: body.gitSource ?? { provider: 'github', repo: '', branch: 'main' },
      webhookSecret: generateWebhookSecret(),
      createdAt: new Date().toISOString(),
      ownerId: user.id,
    };
    projects.push(project);
    await saveProjects(projects);
    // Creator becomes the project owner in project_members so the
    // collaborator list / role checks work uniformly for created vs legacy
    // projects.
    await addMember(project.id, user.id, 'owner', user.id);
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.create',
      projectId: project.id,
      metadata: { name: project.name, framework: project.framework },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.create:', err));
    ctx.res.json(project, 201);
  });

  // ─── Zip upload ────────────────────────────────────────────────────────
  //
  // Two endpoints that take raw binary POST bodies (no multipart parsing —
  // we'd need a new dep and the binary approach is simpler + smaller on the
  // wire). The caller passes name/engine via query string and the zip as
  // the request body. We read it from ctx.req.rawBody which the raw-body
  // patch in raw-body-patch.ts stashes for us.
  //
  // Both endpoints create the project record FIRST, then save the zip under
  // the new projectId, then kick off the first deployment via
  // createZipDeployment. The deployment's lifecycle (build poller, image
  // push, deploy) is identical to the git path from that point on.

  api.post('/api/projects/upload-zip', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const url = new URL(ctx.req.url ?? '', 'http://localhost');
    const name = (url.searchParams.get('name') ?? '').trim();
    if (!name) {
      badRequest(ctx, 'name query parameter is required');
      return;
    }
    const engineRaw = (url.searchParams.get('engine') ?? '').toLowerCase();
    const engine: Engine =
      engineRaw && isValidEngine(engineRaw)
        ? (engineRaw as Engine)
        : 'node';

    // Read the body — raw-body-patch stashes Buffer on req.rawBody. We
    // don't go through ctx.body because that path tries to JSON.parse and
    // would fail on a binary blob.
    const bytes = (ctx.req as { rawBody?: Buffer }).rawBody;
    if (!bytes || bytes.length === 0) {
      badRequest(ctx, 'zip body is required');
      return;
    }
    if (bytes.length > config.maxZipBytes) {
      badRequest(
        ctx,
        `zip too large: ${bytes.length} bytes (max ${config.maxZipBytes})`
      );
      return;
    }
    // Loose magic-byte check: zips start with PK\x03\x04 (or PK\x05\x06 for
    // empty zips). Catches the "user uploaded a tarball by mistake" case
    // before we waste a kaniko build cycle on it.
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      badRequest(ctx, 'file is not a zip (missing PK magic bytes)');
      return;
    }

    const projects = await listProjects();
    const projectId = crypto.randomUUID();
    const now = new Date().toISOString();
    const project: Project = {
      id: projectId,
      name,
      framework: 'auto',
      engine,
      sourceKind: 'zip',
      zipUploadedAt: now,
      // gitSource is required by type; for zip projects we leave a stub so
      // existing code that reads .gitSource.provider etc. doesn't crash on
      // undefined access. The values are unused on the zip path.
      gitSource: { provider: 'github', repo: '', branch: 'main' },
      webhookSecret: generateWebhookSecret(),
      createdAt: now,
      ownerId: user.id,
    };
    projects.push(project);
    await saveProjects(projects);
    await addMember(projectId, user.id, 'owner', user.id);
    await saveZip(projectId, bytes);

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.create',
      projectId,
      metadata: {
        name: project.name,
        framework: project.framework,
        engine,
        sourceKind: 'zip',
        zipBytes: bytes.length,
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.create (zip):', err));

    // Kick off the first deployment. Fire-and-forget — failures land in the
    // deployment row's errorMessage and surface in the UI's deployment list.
    createZipDeployment(project).catch((err) =>
      console.error(`[projects] initial zip deploy for ${projectId}:`, err)
    );

    ctx.res.json(project, 201);
  });

  api.post('/api/projects/:id/reupload-zip', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'deploy')) return;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === id);
    if (!existing) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    if (existing.sourceKind !== 'zip') {
      badRequest(ctx, 'project is not zip-based — use the git deploy flow instead');
      return;
    }

    const bytes = (ctx.req as { rawBody?: Buffer }).rawBody;
    if (!bytes || bytes.length === 0) {
      badRequest(ctx, 'zip body is required');
      return;
    }
    if (bytes.length > config.maxZipBytes) {
      badRequest(
        ctx,
        `zip too large: ${bytes.length} bytes (max ${config.maxZipBytes})`
      );
      return;
    }
    if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      badRequest(ctx, 'file is not a zip (missing PK magic bytes)');
      return;
    }

    const now = new Date().toISOString();
    await saveZip(id, bytes);
    const updated: Project = { ...existing, zipUploadedAt: now };
    const nextProjects = projects.map((p) => (p.id === id ? updated : p));
    await saveProjects(nextProjects);

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.update',
      projectId: id,
      metadata: {
        fieldsChanged: ['zipUploadedAt'],
        zipBytes: bytes.length,
        sourceKind: 'zip',
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.reupload-zip:', err));

    // Trigger a fresh deployment from the new zip.
    const deployment = await createZipDeployment(updated);
    ctx.res.json({ project: updated, deployment });
  });

  api.get('/api/projects/:id', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'viewer');
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;
    void user; // access check complete; project existence verified inside
    const projects = await listProjects();
    const project = projects.find((p) => p.id === id);
    if (!project) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    ctx.res.json(project);
  });

  api.patch('/api/projects/:id', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const body = ctx.body as ProjectUpdateRequest | undefined;
    const validationError = validateUpdate(body);
    if (validationError) {
      badRequest(ctx, validationError);
      return;
    }
    const projects = await listProjects();
    const existing = projects.find((p) => p.id === id);
    if (!existing) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    const updated: Project = {
      ...existing,
      name: body!.name?.trim() ?? existing.name,
      framework: body!.framework ?? existing.framework,
      engine:
        body!.engine !== undefined
          ? (body!.engine as string).toLowerCase() as Engine
          : existing.engine,
      gitSource: {
        provider: existing.gitSource.provider,
        repo: body!.repo?.trim() ?? existing.gitSource.repo,
        branch: body!.branch?.trim() ?? existing.gitSource.branch,
      },
    };
    const nextProjects = projects.map((p) => (p.id === id ? updated : p));
    await saveProjects(nextProjects);
    const fieldsChanged: string[] = [];
    if (body!.name !== undefined) fieldsChanged.push('name');
    if (body!.framework !== undefined) fieldsChanged.push('framework');
    if (body!.engine !== undefined) fieldsChanged.push('engine');
    if (body!.branch !== undefined) fieldsChanged.push('branch');
    if (body!.repo !== undefined) fieldsChanged.push('repo');
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.update',
      projectId: id,
      metadata: {
        fieldsChanged,
        from: {
          name: existing.name,
          framework: existing.framework,
          engine: existing.engine,
          branch: existing.gitSource.branch,
          repo: existing.gitSource.repo,
        },
        to: {
          name: updated.name,
          framework: updated.framework,
          engine: updated.engine,
          branch: updated.gitSource.branch,
          repo: updated.gitSource.repo,
        },
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.update:', err));
    console.log(
      `[projects] patched ${id}: ${[
        body!.name && `name=${body!.name}`,
        body!.framework && `framework=${body!.framework}`,
        body!.engine && `engine=${body!.engine}`,
        body!.branch && `branch=${body!.branch}`,
        body!.repo && `repo=${body!.repo}`,
      ].filter(Boolean).join(', ') || 'no-op'}`
    );
    ctx.res.json(updated);
  });

  api.put('/api/projects/:id', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const body = ctx.body as Partial<Project> | undefined;
    if (!body?.name) {
      badRequest(ctx, 'name is required');
      return;
    }
    const projects = await listProjects();
    const existing = projects.find((p) => p.id === id);
    if (!existing) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    const updated: Project = {
      id: existing.id,
      createdAt: existing.createdAt,
      name: body.name,
      framework: body.framework?.trim() || existing.framework,
      engine: body.engine && isValidEngine(body.engine)
        ? (body.engine as string).toLowerCase() as Engine
        : existing.engine,
      gitSource: body.gitSource ?? existing.gitSource,
      webhookSecret: existing.webhookSecret ?? generateWebhookSecret(),
      ownerId: existing.ownerId,
    };
    const nextProjects = projects.map((p) => (p.id === id ? updated : p));
    await saveProjects(nextProjects);
    // PUT replaces the whole resource; we can't tell which fields "changed"
    // vs simply echoed, so we just record the new state. PATCH above records
    // a structured diff; this is the coarse-grained fallback.
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.update',
      projectId: id,
      metadata: { method: 'PUT', name: updated.name, framework: updated.framework, engine: updated.engine },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.update (PUT):', err));
    ctx.res.json(updated);
  });

  api.delete('/api/projects/:id', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'owner');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const projects = await listProjects();
    const existing = projects.find((p) => p.id === id);
    if (!existing) {
      notFound(ctx, `project ${id} not found`);
      return;
    }

    const summary = await cascadeDeleteProject(id);
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.delete',
      projectId: id,
      metadata: {
        name: existing.name,
        deploymentsRemoved: summary.deploymentsRemoved,
        domainsRemoved: summary.domainsRemoved,
        k8sTornDown: summary.k8sTornDown,
        jobsDeleted: summary.jobsDeleted,
        certsDeleted: summary.certsDeleted,
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.delete:', err));
    console.log(
      `[projects] deleted ${id}: ${summary.deploymentsRemoved} deployments, ` +
        `${summary.domainsRemoved} domains, ${summary.k8sTornDown} k8s apps, ` +
        `${summary.jobsDeleted} build jobs, ${summary.certsDeleted} certs`
    );

    const nextProjects = projects.filter((p) => p.id !== id);
    await saveProjects(nextProjects);
    ctx.res.writeHead(204);
    ctx.res.end();
  });
}

/**
 * Tear down everything a project created: stop pollers, delete k8s Deployments
 * (with their Service+Ingress+env Secret), cancel inflight build Jobs, delete
 * cert-manager Certificates for verified custom domains, then drop all DB rows
 * owned by the project. Harbor images are intentionally NOT deleted here
 * (Harbor API cleanup is a follow-up).
 *
 * Returns a summary for logging. All k8s/cert errors are caught and counted
 * so one missing resource doesn't abort the rest of the cascade.
 */
interface CascadeSummary {
  deploymentsRemoved: number;
  domainsRemoved: number;
  k8sTornDown: number;
  jobsDeleted: number;
  certsDeleted: number;
}

async function cascadeDeleteProject(projectId: string): Promise<CascadeSummary> {
  const BUILD_NAMESPACE = process.env.BUILD_NAMESPACE ?? 'web-deploy-build';
  const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';

  await stopPollersForProject(projectId);

  const deployments = await listDeploymentsByProject(projectId);
  let k8sTornDown = 0;
  let jobsDeleted = 0;
  for (const d of deployments) {
    if (d.k8sDeployment) {
      await teardownDeploy(d.id).catch((err) =>
        console.error(`[projects] teardownDeploy ${d.id}:`, err)
      );
      k8sTornDown++;
    }
    if (d.jobName) {
      await deleteJob(BUILD_NAMESPACE, d.jobName).catch((err) =>
        console.error(`[projects] deleteJob ${d.jobName}:`, err)
      );
      jobsDeleted++;
    }
  }

  const removedDomains = await deleteDomainsByProject(projectId);
  let certsDeleted = 0;
  for (const dom of removedDomains) {
    if (dom.status !== 'verified' && dom.sslStatus !== 'ready') continue;
    await deleteCertificate(APPS_NAMESPACE, certNameFor(dom.hostname)).catch((err) =>
      console.error(`[projects] deleteCertificate ${dom.hostname}:`, err)
    );
    certsDeleted++;
  }

  await deleteEnvVarsByProject(projectId);
  await deleteVcsToken(projectId);
  await deleteNotificationConfig(projectId);
  // Best-effort: drop the uploaded zip if this was a zip project. Idempotent
  // (deleteZip swallows ENOENT) so git projects hitting this branch is fine.
  await deleteZip(projectId).catch((err) =>
    console.error(`[projects] deleteZip for ${projectId}:`, err)
  );
  const deploymentsRemoved = await deleteDeploymentsByProject(projectId);
  // Clean up membership + any pending invitations so the deleted project
  // doesn't leave dangling rows. Returns counts aren't surfaced in the
  // summary because they're rarely interesting for ops logs.
  await removeAllMembersForProject(projectId);
  await removePendingForProject(projectId);

  return {
    deploymentsRemoved,
    domainsRemoved: removedDomains.length,
    k8sTornDown,
    jobsDeleted,
    certsDeleted,
  };
}
