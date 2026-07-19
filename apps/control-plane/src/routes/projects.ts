import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type { Project, ProjectListResponse, ProjectUpdateRequest, ApiError, Engine, ResourceLimits, User } from '@web-deploy/shared-types';
import { ENGINE_VERSIONS, DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { RUNTIME_PROJECT_LIMITS } from '../quotas/defaults.ts';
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
import { deleteVcsToken } from '../db/vcs-tokens.ts';
import { deleteNotificationConfig } from '../db/notifications.ts';
import { stopPollersForProject } from '../build-pipeline.ts';
import { createZipDeployment } from './deployments.ts';
import { QuotaExceededError } from '../quotas/check.ts';
import { computeProjectUsage } from '../quotas/usage.ts';
import { teardownDeploy, teardownProjectStableRouting } from '@web-deploy/deploy-orchestrator';
import { deleteProjectRepository } from '@web-deploy/build-orchestrator';
import { deleteJob } from '@web-deploy/k8s-client';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import { config } from '../config.ts';
import { saveZip, deleteZip, readZip } from '../uploads/storage.ts';
import { findStripPrefix, extractPackageJsonScripts, detectFrameworkFromZip, detectEngineVersionFromZip } from '../uploads/zip-scan.ts';
import { inspectGitRepo, friendlyGitError } from '../uploads/git-scan.ts';
import { slugify, uniqueSlug } from '../projects/slug.ts';
import { ensureProjectDnsRecord, deleteProjectDnsRecord } from '../cloudflare/dns.ts';
import { removeTunnelHostnameRule } from '../cloudflare/tunnel.ts';
import { getProjectCloudflareCreds, getProjectCloudflareSummary } from '../cloudflare/user-cf.ts';
import { getUser } from '../db/users.ts';

function badRequest(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'bad_request', message };
  ctx.res.json(body, 400);
}

function notFound(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'not_found', message };
  ctx.res.json(err, 404);
}

/**
 * Backfill detectedScripts for zip projects created before the scripts-editor
 * feature shipped. Reads the stored zip from disk, extracts package.json
 * scripts, sets sensible defaults for startScript/buildScript, and persists
 * the updated record. Returns the patched project (or the input unchanged
 * when no backfill was needed or the zip file is missing/corrupt).
 *
 * Safe to call repeatedly — once detectedScripts is populated, subsequent
 * calls are no-ops. Errors are swallowed (logged) so a corrupt zip never
 * breaks GET /api/projects/:id; the dashboard will show "no scripts
 * detected" instead.
 */
async function backfillScriptsIfMissing(project: Project): Promise<Project> {
  if (project.sourceKind !== 'zip') return project;
  if (project.detectedScripts) return project;
  try {
    const bytes = await readZip(project.id);
    const stripPrefix = project.zipStripPrefix ?? findStripPrefix(bytes);
    const detected = extractPackageJsonScripts(bytes, stripPrefix) ?? {};
    const startScriptDefault = detected.start
      ? 'start'
      : Object.keys(detected).sort()[0] ?? 'start';
    const backfilled: Project = {
      ...project,
      detectedScripts: detected,
      startScript: project.startScript ?? startScriptDefault,
      buildScript: project.buildScript ?? (detected.build ? 'build' : undefined),
    };
    // Persist so we never re-read the zip for this project again. Race-free
    // against concurrent PATCHes because listProjects/saveProjects is the
    // single serialized path for project mutations.
    const all = await listProjects();
    const next = all.map((p) => (p.id === project.id ? backfilled : p));
    await saveProjects(next);
    console.log(
      `[projects] backfilled detectedScripts for legacy zip project ${project.id}: ${Object.keys(detected).length} scripts`
    );
    return backfilled;
  } catch (err) {
    console.error(`[projects] backfill failed for ${project.id}:`, err);
    return project;
  }
}

/**
 * Frameworks the build orchestrator can deploy. Order mirrors detect-
 * framework.ts SUPPORTED_FRAMEWORKS — 'auto' first, then SSR meta, backend,
 * PHP, Python, Go, Java, Ruby, Elixir, C#, SPA, legacy. Kept inline (vs.
 * imported from detect-framework.ts) so a typo here is caught at compile
 * time rather than via runtime drift.
 */
const ALLOWED_FRAMEWORKS = [
  'auto',
  // SSR meta-frameworks
  'next', 'nuxt', 'sveltekit', 'remix', 'astro',
  // Backend (route to auto.ts but appear in detection + picker)
  'nestjs', 'express', 'fastify', 'hono', 'adonis', 'elysia',
  // SPA
  'react', 'vue', 'angular', 'svelte', 'solid', 'preact', 'lit',
  // PHP (route to php.ts — all share one Dockerfile, v1 informational)
  'laravel', 'symfony', 'codeigniter', 'cakephp', 'yii',
  'laminas', 'phalcon', 'fuelphp', 'slim', 'lumen',
  'flight', 'fatfree', 'klein', 'mezzio', 'spiral',
  'swoole', 'wordpress', 'drupal', 'joomla',
  // Python (route to python.ts — all share one Dockerfile, v1 informational)
  'fastapi', 'django', 'flask', 'starlette', 'sanic',
  'falcon', 'litestar', 'quart', 'pyramid', 'bottle',
  // Go (route to go.ts — all share one Dockerfile)
  'gin', 'echo', 'fiber', 'chi', 'gorilla',
  'beego', 'buffalo', 'revel', 'goa', 'huma',
  'httprouter', 'encore', 'atreugo', 'gofr',
  // Java (route to java.ts — all share one Dockerfile)
  'spring', 'quarkus', 'micronaut', 'dropwizard', 'vertx',
  'play', 'javalin', 'struts', 'grails', 'helidon',
  'spark', 'ratpack', 'jersey', 'wicket',
  // Ruby (route to ruby.ts — all share one Dockerfile)
  'rails', 'sinatra', 'hanami', 'roda', 'padrino',
  'grape', 'camping',
  // Elixir (route to elixir.ts — all share one Dockerfile)
  'phoenix', 'plug', 'surface', 'ash', 'liveview',
  // C# / .NET (route to csharp.ts — all share one Dockerfile)
  'aspnet', 'blazor', 'signalr', 'orleans', 'nancy',
  'masstransit', 'umbraco', 'grpc', 'orchard',
  'servicestack', 'abp', 'wcf',
  // Legacy
  'elit', 'vite', 'static',
];
/**
 * Engines the dashboard can pick at project-create time. Order matches
 * detect-engine.ts SUPPORTED_ENGINES — JS first, then non-JS by usage
 * frequency. Kept inline (vs. imported from detect-engine.ts) so a typo
 * here is caught at compile time rather than via runtime field-name drift.
 */
const ALLOWED_ENGINES: Engine[] = [
  'node', 'bun', 'deno',
  'python', 'go', 'ruby', 'php', 'java', 'csharp', 'elixir', 'rust', 'zig',
];

/**
 * Stamp the project-stable URL + per-project CF resolution onto a Project
 * before serializing for API responses.
 *
 *   - `stableUrl` is derivable from slug + APPS_BASE_DOMAIN (the control plane
 *     env var), so we don't persist it — every response computes it on the
 *     fly. Keep this consistent with `projectStableUrl()` in
 *     deploy-orchestrator. HTTPS scheme is hardcoded — Cloudflare terminates
 *     TLS at its edge. No port suffix — public DNS resolves to CF Edge which
 *     serves 443.
 *   - `cloudflare` is the per-project CF resolution result — `{ selected?,
 *     available, platformDefault? }`. `selected` is the account/tunnel this
 *     project's custom domains route through (resolved from
 *     `cloudflareAccountId` + owner's accounts + platform-default fallback).
 *     `available` is the owner's accounts for the picker dropdown.
 *     Collaborators see the CNAME target via `selected.cnameTarget` without
 *     needing their own CF.
 *
 * Async because of the User lookup. All 5 serialisation call sites await it.
 *
 * Defensive: legacy projects without a slug (created before slug rollout,
 * and not yet backfilled on this boot) get a fallback to the projectId so
 * the API doesn't 500. Projects without ownerId (legacy, not yet claimed)
 * get `cloudflare: { selected: undefined, available: [], platformDefault }`
 * — they can't have custom domains anyway.
 */
async function withStableUrl(project: Project, ownerCache?: Map<string, User>): Promise<Project> {
  const base = process.env.APPS_BASE_DOMAIN;
  if (!base) throw new Error('APPS_BASE_DOMAIN env var is required');
  const hostSegment = project.slug ?? project.id;
  const cloudflare = await getProjectCloudflareSummary(project, ownerCache);
  return {
    ...project,
    stableUrl: `https://${hostSegment}.${base}/`,
    cloudflare,
  };
}

/**
 * npm script-name rules: letters/digits/underscore/dash/colon, must start with
 * a letter or underscore. Same rule npm enforces when running `npm run <name>`.
 * Hoisted to module level so the create + PATCH /scripts + upload-zip paths
 * all share one definition.
 */
const SCRIPT_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_:-]*$/;

/**
 * Validate the four script-related fields on a request body. All fields are
 * OPTIONAL from this helper's perspective — callers that require some subset
 * (e.g. PATCH /scripts requires customScripts + startScript) enforce that
 * themselves after calling.
 *
 * Rules:
 *   - customScripts (if present): object → each key matches SCRIPT_NAME_RE,
 *     each value is a non-empty string ≤1024 chars
 *   - startScript (if present): non-empty string, and if customScripts is
 *     also provided, must be a key in it
 *   - buildScript/installScript (if present): '' means "skip"; any other
 *     string must be a key in customScripts (when customScripts is provided)
 *
 * Returns `{ ok: true, value: {...} }` with only the fields that were present
 * (so callers can spread conditionally). On failure, `{ ok: false, message }`
 * with a user-facing message.
 */
type ScriptsValidationResult =
  | {
      ok: true;
      value: {
        customScripts?: Record<string, string>;
        installScript?: string;
        buildScript?: string;
        startScript?: string;
      };
    }
  | { ok: false; message: string };

function validateScriptsFields(body: {
  customScripts?: unknown;
  installScript?: unknown;
  buildScript?: unknown;
  startScript?: unknown;
} | undefined): ScriptsValidationResult {
  if (!body) return { ok: true, value: {} };

  // customScripts — if present, must be an object with valid keys/values.
  let customScripts: Record<string, string> | undefined;
  if (body.customScripts !== undefined) {
    if (
      typeof body.customScripts !== 'object' ||
      body.customScripts === null ||
      Array.isArray(body.customScripts)
    ) {
      return { ok: false, message: 'customScripts must be an object' };
    }
    customScripts = {};
    for (const [k, v] of Object.entries(
      body.customScripts as Record<string, unknown>
    )) {
      if (!SCRIPT_NAME_RE.test(k)) {
        return {
          ok: false,
          message: `invalid script name "${k}" (must match ${SCRIPT_NAME_RE})`,
        };
      }
      if (typeof v !== 'string' || v.length === 0) {
        return {
          ok: false,
          message: `script "${k}" value must be a non-empty string`,
        };
      }
      if (v.length > 1024) {
        return {
          ok: false,
          message: `script "${k}" value too long (max 1024 chars)`,
        };
      }
      customScripts[k] = v;
    }
  }

  // startScript — if present, non-empty string; if customScripts is provided,
  // must be a key in it.
  let startScript: string | undefined;
  if (body.startScript !== undefined) {
    if (typeof body.startScript !== 'string' || !body.startScript) {
      return { ok: false, message: 'startScript must be a non-empty string' };
    }
    if (
      customScripts !== undefined &&
      !Object.prototype.hasOwnProperty.call(customScripts, body.startScript)
    ) {
      return {
        ok: false,
        message: `startScript "${body.startScript}" must be one of the script names: ${customScripts !== undefined ? Object.keys(customScripts).join(', ') : ''}`,
      };
    }
    startScript = body.startScript;
  }

  // buildScript — '' = skip build, otherwise must be a key in customScripts
  // (when customScripts is provided).
  let buildScript: string | undefined;
  if (body.buildScript !== undefined) {
    if (body.buildScript === '') {
      buildScript = '';
    } else if (typeof body.buildScript === 'string') {
      if (
        customScripts !== undefined &&
        !Object.prototype.hasOwnProperty.call(customScripts, body.buildScript)
      ) {
        return {
          ok: false,
          message: `buildScript "${body.buildScript}" must be a key in customScripts or empty (to skip build)`,
        };
      }
      buildScript = body.buildScript;
    } else {
      return { ok: false, message: 'buildScript must be a string' };
    }
  }

  // installScript — same shape as buildScript. '' = no extra install step.
  let installScript: string | undefined;
  if (body.installScript !== undefined) {
    if (body.installScript === '') {
      installScript = '';
    } else if (typeof body.installScript === 'string') {
      if (
        customScripts !== undefined &&
        !Object.prototype.hasOwnProperty.call(customScripts, body.installScript)
      ) {
        return {
          ok: false,
          message: `installScript "${body.installScript}" must be a key in customScripts or empty (default install only)`,
        };
      }
      installScript = body.installScript;
    } else {
      return { ok: false, message: 'installScript must be a string' };
    }
  }

  return {
    ok: true,
    value: { customScripts, startScript, buildScript, installScript },
  };
}

/**
 * True if `raw` is a valid Engine string (case-insensitive). Used by both
 * POST and PATCH validation so casing rules stay uniform.
 */
function isValidEngine(raw: unknown): boolean {
  return typeof raw === 'string' && (ALLOWED_ENGINES as string[]).includes(raw.toLowerCase());
}

/**
 * True if `version` is in the curated `ENGINE_VERSIONS` allowlist for the
 * given engine. Defense against typos AND image-tag injection — without
 * this check, a malicious `engineVersion: '22; rm -rf /'` would land in
 * the Dockerfile's FROM line. Curated list guarantees the value is one of
 * a handful of pre-approved version strings.
 */
function isValidEngineVersion(engine: Engine, version: unknown): boolean {
  if (typeof version !== 'string') return false;
  const allowed = ENGINE_VERSIONS[engine];
  return Array.isArray(allowed) && allowed.includes(version);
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
  // engineVersion validation — only checked when engine is also being set
  // (or matches the project's existing engine). When the user changes engine,
  // they must send a version that's valid for the NEW engine; if they omit
  // engineVersion, we reject so they consciously pick a version for the new
  // engine rather than silently inheriting an incompatible string.
  if (body.engineVersion !== undefined) {
    const engineForCheck = (body.engine as Engine | undefined);
    if (!engineForCheck || !isValidEngineVersion(engineForCheck, body.engineVersion)) {
      const list = engineForCheck ? ENGINE_VERSIONS[engineForCheck].join(', ') : '(unknown engine)';
      return `engineVersion must be one of ${list} for engine "${engineForCheck ?? '?'}"`;
    }
  }
  if (body.branch !== undefined) {
    if (typeof body.branch !== 'string' || !body.branch.trim()) return 'branch must be a non-empty string';
  }
  if (body.repo !== undefined) {
    if (typeof body.repo !== 'string' || !body.repo.trim()) return 'repo must be a non-empty string';
  }
  const keys = Object.keys(body);
  for (const k of keys) {
    if (!['name', 'framework', 'engine', 'engineVersion', 'branch', 'repo', 'cloudflareAccountId', 'resourceLimits'].includes(k)) {
      return `unknown field "${k}" — only name, framework, engine, engineVersion, branch, repo, cloudflareAccountId, resourceLimits are mutable`;
    }
  }
  // cloudflareAccountId sync validation: must be string, null, or undefined.
  // Async validation (UUID ownership check) happens in the handler after we
  // have `existing.ownerId` loaded.
  if (body.cloudflareAccountId !== undefined) {
    if (body.cloudflareAccountId !== null && typeof body.cloudflareAccountId !== 'string') {
      return 'cloudflareAccountId must be a string, null, or omitted';
    }
    if (typeof body.cloudflareAccountId === 'string' && !body.cloudflareAccountId.trim()) {
      return 'cloudflareAccountId must be a non-empty string when set';
    }
  }
  // resourceLimits sync validation: null (clear override), or a partial object
  // of numeric-or-null fields. Each present field must be:
  //   - null (= unlimited), OR
  //   - a positive finite number
  // `maxNetworkBytesPerMonth` is accepted (kept in shape) but ignored at
  // project scope — network is CF-account-attributed.
  if (body.resourceLimits !== undefined) {
    const rl = body.resourceLimits;
    if (rl === null) return null; // clear override
    if (typeof rl !== 'object') return 'resourceLimits must be an object or null';
    const allowed = [
      'perDeployMemoryMi',
      'perDeployCpuM',
      'maxMemoryMi',
      'maxCpuM',
      'maxDeployments',
      'maxDiskGi',
      'maxNetworkBytesPerMonth',
    ];
    for (const k of Object.keys(rl)) {
      if (!allowed.includes(k)) {
        return `unknown resourceLimits field "${k}"`;
      }
    }
    for (const k of allowed) {
      if (k in rl) {
        const v = (rl as Record<string, unknown>)[k];
        if (v === null) continue; // null = unlimited
        if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
          return `resourceLimits.${k} must be a positive finite number or null (unlimited)`;
        }
      }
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
    // Preload distinct owners into a per-request cache so `withStableUrl`'s
    // User lookup doesn't become N×M reads on the list endpoint (each
    // project would otherwise re-fetch its owner to enumerate accounts).
    const ownerIds = [...new Set(projects.map((p) => p.ownerId).filter((id): id is string => Boolean(id)))];
    const ownerCache = new Map<string, User>();
    await Promise.all(
      ownerIds.map(async (id) => {
        const u = await getUser(id);
        if (u) ownerCache.set(id, u);
      })
    );
    const response: ProjectListResponse = {
      projects: await Promise.all(projects.map((p) => withStableUrl(p, ownerCache))),
    };
    ctx.res.json(response);
  });

  api.post('/api/projects', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const body = ctx.body as Partial<Project> & {
      customScripts?: unknown;
      installScript?: unknown;
      buildScript?: unknown;
      startScript?: unknown;
    } | undefined;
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
    // Engine version: validate against curated list when provided. Reject
    // early on invalid — unlike engine, we DO 400 here because silently
    // falling back to a default version when the user explicitly typed one
    // would mask typos that the UI's dropdown prevents. Default = the
    // per-engine default when omitted (legacy callers).
    let engineVersion: string = DEFAULT_ENGINE_VERSION[engine];
    if (body.engineVersion !== undefined) {
      if (!isValidEngineVersion(engine, body.engineVersion)) {
        const list = ENGINE_VERSIONS[engine].join(', ');
        badRequest(ctx, `engineVersion must be one of: ${list} for engine "${engine}"`);
        return;
      }
      engineVersion = body.engineVersion;
    }

    // Optional scripts fields — sent by the "Git clone" tab when the user
    // picks install/build/start scripts (and optionally edits the map)
    // BEFORE clicking Create. Git-clone projects always send customScripts
    // (Option A3 in the plan): the server has no detectedScripts to fall
    // back on, so the full edited map IS the source of truth. Validation
    // reuses the same helper as PATCH /scripts so rules stay in sync.
    const scriptsFields = validateScriptsFields(body);
    if (!scriptsFields.ok) {
      badRequest(ctx, scriptsFields.message);
      return;
    }

    const projects = await listProjects();
    // Generate the id BEFORE the slug so uniqueSlug can prepend it on
    // collision (`<id>-<slugified-name>`). Without an id, two projects with
    // the same name would get `-2`/`-3` suffixes; with it, the colliding one
    // gets a guaranteed-unique prefix that still surfaces the name.
    const id = crypto.randomUUID();
    const slug = uniqueSlug(
      slugify(body.name),
      projects.map((p) => p.slug).filter(Boolean),
      id
    );
    const project: Project = {
      id,
      name: body.name,
      slug,
      framework,
      engine,
      engineVersion,
      gitSource: body.gitSource ?? { provider: 'github', repo: '', branch: 'main' },
      webhookSecret: generateWebhookSecret(),
      createdAt: new Date().toISOString(),
      ownerId: user.id,
      // Only persist script fields when provided — keeps legacy callers'
      // project records byte-identical (no new keys appear on the record
      // if they didn't send anything).
      ...(scriptsFields.value.customScripts !== undefined
        ? { customScripts: scriptsFields.value.customScripts }
        : {}),
      ...(scriptsFields.value.installScript !== undefined
        ? { installScript: scriptsFields.value.installScript }
        : {}),
      ...(scriptsFields.value.buildScript !== undefined
        ? { buildScript: scriptsFields.value.buildScript }
        : {}),
      ...(scriptsFields.value.startScript !== undefined
        ? { startScript: scriptsFields.value.startScript }
        : {}),
    };
    projects.push(project);
    await saveProjects(projects);
    // Provision CF DNS for the stable URL (`<slug>.<zone>`). Best-effort —
    // if CF API is unreachable, the project still saves; backfill on next
    // boot will retry. Logged not awaited to keep create latency low.
    if (project.slug) {
      void ensureProjectDnsRecord(project.slug).catch((err) =>
        console.error(`[cloudflare] ensureProjectDnsRecord(${project.slug}):`, err)
      );
    }
    // Creator becomes the project owner in project_members so the
    // collaborator list / role checks work uniformly for created vs legacy
    // projects.
    await addMember(project.id, user.id, 'owner', user.id);
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.create',
      projectId: project.id,
      metadata: {
        name: project.name,
        framework: project.framework,
        ...(scriptsFields.value.customScripts !== undefined
          ? {
              scriptsCount: Object.keys(scriptsFields.value.customScripts).length,
              startScript: scriptsFields.value.startScript ?? '(default)',
              buildScript: scriptsFields.value.buildScript ?? '(skip)',
              installScript: scriptsFields.value.installScript ?? '(default)',
            }
          : {}),
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.create:', err));
    ctx.res.json(await withStableUrl(project), 201);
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
    // Engine version query param — validated against ENGINE_VERSIONS[engine].
    // Falls back to detection from package.json's `engines.node` (node only,
    // v1), then to DEFAULT_ENGINE_VERSION[engine] when neither produces a value.
    const engineVersionRaw = url.searchParams.get('engineVersion') ?? '';
    let engineVersion: string;
    if (engineVersionRaw && isValidEngineVersion(engine, engineVersionRaw)) {
      engineVersion = engineVersionRaw;
    } else {
      // If the user sent an invalid version, reject rather than silently
      // falling back — UI's dropdown prevents this but we still 400 to
      // surface bugs in API callers (CLI/scripts).
      if (engineVersionRaw && !isValidEngineVersion(engine, engineVersionRaw)) {
        const list = ENGINE_VERSIONS[engine].join(', ');
        badRequest(ctx, `engineVersion must be one of: ${list} for engine "${engine}"`);
        return;
      }
      engineVersion = DEFAULT_ENGINE_VERSION[engine];
    }
    // Framework query param — validated against ALLOWED_FRAMEWORKS. Falls
    // back to auto-detection from the zip's package.json when not provided
    // or invalid. Auto-detection runs after we read the bytes below.
    const frameworkRaw = (url.searchParams.get('framework') ?? '').toLowerCase();
    const frameworkExplicit =
      frameworkRaw && ALLOWED_FRAMEWORKS.includes(frameworkRaw) ? frameworkRaw : null;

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
    const zipStripPrefix = findStripPrefix(bytes);
    // Extract package.json scripts at upload so the dashboard's Scripts tab
    // has something to show without re-parsing the zip on every page load.
    // Returns null when package.json is missing or has no scripts — we just
    // fall back to empty + defaults (startScript='start', buildScript omitted).
    const detectedScripts = extractPackageJsonScripts(bytes, zipStripPrefix) ?? {};
    // Framework: use explicit ?framework= override when valid, otherwise
    // auto-detect from package.json. Falls through to 'auto' when neither
    // produces a value (no package.json, no matching dep).
    const framework =
      frameworkExplicit ??
      detectFrameworkFromZip(bytes, zipStripPrefix) ??
      'auto';
    // Engine version: when no explicit ?engineVersion= was sent (or it was
    // invalid + we didn't 400 above), try to detect from package.json's
    // `engines.node`. Only node is supported in v1 — for other engines the
    // detect call returns null and we keep the DEFAULT_ENGINE_VERSION already
    // assigned above.
    if (!engineVersionRaw) {
      const detectedVersion = detectEngineVersionFromZip(bytes, zipStripPrefix, engine);
      if (detectedVersion) engineVersion = detectedVersion;
    }
    const startScriptDefault = detectedScripts.start
      ? 'start'
      : Object.keys(detectedScripts).sort()[0] ?? 'start';

    // The upload form supports a full scripts editor — when the user adds /
    // edits / removes scripts before clicking Create, the modified map rides
    // in as a base64-JSON header (raw-binary POST body can't carry JSON, and
    // query params cap out around 8KB which a 5-script map with 1KB values
    // would blow past). Header value limit is 16KB on most servers, plenty.
    // Absent header = user didn't modify; we use detectedScripts verbatim.
    let customScripts: Record<string, string> | undefined;
    const headerB64 = ctx.req.headers['x-custom-scripts-b64'];
    if (typeof headerB64 === 'string' && headerB64.length > 0) {
      try {
        const decoded = Buffer.from(headerB64, 'base64').toString('utf8');
        const parsed = JSON.parse(decoded);
        if (
          typeof parsed !== 'object' ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          badRequest(ctx, 'X-Custom-Scripts-B64 must decode to a JSON object');
          return;
        }
        const sanitized: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (!SCRIPT_NAME_RE.test(k)) {
            badRequest(ctx, `invalid script name "${k}" in X-Custom-Scripts-B64`);
            return;
          }
          if (typeof v !== 'string' || v.length === 0) {
            badRequest(ctx, `script "${k}" value must be a non-empty string`);
            return;
          }
          if (v.length > 1024) {
            badRequest(ctx, `script "${k}" value too long (max 1024 chars)`);
            return;
          }
          sanitized[k] = v;
        }
        customScripts = sanitized;
      } catch (err) {
        badRequest(ctx, `X-Custom-Scripts-B64 decode/parse failed: ${(err as Error).message}`);
        return;
      }
    }

    // The "source of truth" for picker validation is customScripts when set
    // (user modified the map), otherwise detectedScripts (read-only flow).
    const pickerSource = customScripts ?? detectedScripts;

    // Optional inline picker from the upload form. When the user picks
    // install/build/start scripts BEFORE clicking Create (the new flow on
    // ProjectCreate), those selections arrive as query params and override
    // the detection defaults. Validation: each name (when non-empty) must
    // be a key in pickerSource — otherwise the user is pointing at a
    // script that doesn't exist, which would silently never run.
    const startParam = (url.searchParams.get('startScript') ?? '').trim();
    const buildParam = (url.searchParams.get('buildScript') ?? '').trim();
    const installParam = (url.searchParams.get('installScript') ?? '').trim();
    const startScript =
      startParam && Object.prototype.hasOwnProperty.call(pickerSource, startParam)
        ? startParam
        : startScriptDefault;
    const buildScript =
      buildParam === ''
        ? detectedScripts.build
          ? 'build'
          : undefined
        : Object.prototype.hasOwnProperty.call(pickerSource, buildParam)
        ? buildParam
        : undefined;
    const installScript =
      installParam === ''
        ? undefined
        : Object.prototype.hasOwnProperty.call(pickerSource, installParam)
        ? installParam
        : undefined;

    const project: Project = {
      id: projectId,
      name,
      // projectId is already generated above (before the bytes were read);
      // uniqueSlug prepends it on collision → `<projectId>-<slugified-name>`.
      slug: uniqueSlug(
        slugify(name),
        projects.map((p) => p.slug).filter(Boolean),
        projectId
      ),
      framework,
      engine,
      engineVersion,
      sourceKind: 'zip',
      zipUploadedAt: now,
      zipStripPrefix,
      detectedScripts,
      customScripts,
      startScript,
      buildScript,
      installScript,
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
    // Same DNS-provisioning pattern as the JSON create path above — see
    // comment there. Fire-and-forget; backfill on boot covers any miss.
    if (project.slug) {
      void ensureProjectDnsRecord(project.slug).catch((err) =>
        console.error(`[cloudflare] ensureProjectDnsRecord(${project.slug}):`, err)
      );
    }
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
    createZipDeployment(project, user.username).catch((err) =>
      console.error(`[projects] initial zip deploy for ${projectId}:`, err)
    );

    ctx.res.json(project, 201);
  });

  // ─── Git clone inspection ─────────────────────────────────────────────
  //
  // Used by the "Git clone" tab on the New project page. The user pastes a
  // git URL, clicks ตรวจสอบ, and we shallow-clone to read package.json +
  // top-level layout. Same data shape as zip inspection so the dashboard
  // reuses detectEngine() + scripts extraction verbatim.
  //
  // Public repos only — private URLs would need a credentials helper we
  // don't ship yet. Errors carry a stable `.code` so the client can map
  // INVALID_URL/CREDENTIALS_BLOCKED (400) vs CLONE_FAILED/TIMEOUT (422).
  api.post('/api/projects/inspect-git', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;

    const body = ctx.body as { url?: unknown } | undefined;
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    if (!url) {
      badRequest(ctx, 'url is required');
      return;
    }
    try {
      const result = await inspectGitRepo(url, { timeoutMs: 30_000 });
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'project.inspect-git',
        projectId: 'unknown',
        metadata: { url, defaultBranch: result.defaultBranch, hasPackageJson: result.packageJson !== null },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] project.inspect-git:', err));
      ctx.res.json(result, 200);
    } catch (err) {
      const code = (err as Error & { code?: string }).code;
      if (code === 'INVALID_URL' || code === 'CREDENTIALS_BLOCKED') {
        badRequest(ctx, (err as Error).message);
        return;
      }
      // CLONE_FAILED / TIMEOUT / unexpected — 422 with friendly mapping.
      const message = friendlyGitError((err as Error).message);
      ctx.res.json({ message, error: code ?? 'CLONE_FAILED' }, 422);
    }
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
    const newStripPrefix = findStripPrefix(bytes);
    const newDetectedScripts = extractPackageJsonScripts(bytes, newStripPrefix) ?? {};
    // Preserve user's script selections IF the named scripts still exist in
    // the new detection (or in their customScripts override). This is the
    // common case: re-upload same project → scripts unchanged → keep picks.
    // When the new package.json dropped the chosen script, fall back to
    // detection defaults and let the UI re-sync from customScripts/detected.
    const finalScripts = existing.customScripts ?? newDetectedScripts;
    const startScriptStillValid =
      existing.startScript && Object.prototype.hasOwnProperty.call(finalScripts, existing.startScript);
    const buildScriptStillValid =
      !existing.buildScript ||
      Object.prototype.hasOwnProperty.call(finalScripts, existing.buildScript);
    const updated: Project = {
      ...existing,
      zipUploadedAt: now,
      zipStripPrefix: newStripPrefix,
      detectedScripts: newDetectedScripts,
      startScript: startScriptStillValid
        ? existing.startScript
        : newDetectedScripts.start
          ? 'start'
          : Object.keys(newDetectedScripts).sort()[0] ?? 'start',
      buildScript: buildScriptStillValid
        ? existing.buildScript
        : newDetectedScripts.build
          ? 'build'
          : undefined,
    };
    const nextProjects = projects.map((p) => (p.id === id ? updated : p));
    await saveProjects(nextProjects);

    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.update',
      projectId: id,
      metadata: {
        fieldsChanged: ['zipUploadedAt', 'zipStripPrefix', 'detectedScripts', 'startScript', 'buildScript'],
        zipBytes: bytes.length,
        sourceKind: 'zip',
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.reupload-zip:', err));

    // Trigger a fresh deployment from the new zip.
    try {
      const deployment = await createZipDeployment(updated, user.username);
      ctx.res.json({ project: updated, deployment });
    } catch (err) {
      if (err instanceof QuotaExceededError) {
        ctx.res.json({ error: 'quota_exceeded', ...err.result }, 402);
        return;
      }
      throw err;
    }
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
    // Lazy backfill for zip projects created before the scripts-editor
    // feature. Returns the project unchanged for non-zip projects.
    const withScripts = await backfillScriptsIfMissing(project);
    ctx.res.json(await withStableUrl(withScripts));
  });

  // GET /api/projects/:id/usage — project-scoped resource usage for the
  // dashboard's project Usage tab. One fetch returns disk + per-deploy rows
  // + aggregate allocated + actual (from on-demand metrics-server call).
  // Limits in the response are the PROJECT's effective caps (per-project
  // override → owner override → platform default). Members viewing the page
  // see the same numbers the owner sees.
  api.get('/api/projects/:id/usage', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const member = await requireProjectAccess(ctx, id, 'viewer');
    if (!member) return;
    if (!requirePatScope(ctx, 'read')) return;
    const projects = await listProjects();
    const project = projects.find((p) => p.id === id);
    if (!project) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    // Resolve the owner — limits + per-deploy caps live on the owner's user
    // record, not the actor's. Members viewing this page get the owner's
    // numbers (intentional — see comment above).
    const owner = project.ownerId ? await getUser(project.ownerId) : null;
    if (!owner) {
      notFound(ctx, `project ${id} has no owner; cannot compute usage`);
      return;
    }
    const usage = await computeProjectUsage(project, owner);
    ctx.res.json(usage);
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
    // Resolve engine + engineVersion together (PUT comment above explains
    // the rationale — engine swap invalidates the previous version).
    const patchedEngine: Engine =
      body!.engine !== undefined
        ? (body!.engine as string).toLowerCase() as Engine
        : (existing.engine ?? 'node');
    let patchedEngineVersion: string;
    if (body!.engineVersion !== undefined) {
      patchedEngineVersion = body!.engineVersion;
    } else if (body!.engine !== undefined) {
      patchedEngineVersion = DEFAULT_ENGINE_VERSION[patchedEngine];
    } else {
      patchedEngineVersion = existing.engineVersion ?? DEFAULT_ENGINE_VERSION[patchedEngine];
    }

    // Resolve cloudflareAccountId (M7.6). Sync validation already done in
    // validateUpdate (string|null|undefined); async ownership check now —
    // UUID must be in the project owner's cloudflareAccounts. The sentinel
    // 'platform-default' is always accepted (will fall back gracefully at
    // runtime if the operator didn't configure env). null clears the
    // binding (also falls back to platform default).
    let patchedCloudflareAccountId: string | undefined = existing.cloudflareAccountId;
    let cfBindingChanged = false;
    if (body!.cloudflareAccountId !== undefined) {
      const requested = body!.cloudflareAccountId;
      if (requested === null) {
        patchedCloudflareAccountId = undefined;
        cfBindingChanged = true;
      } else if (requested === 'platform-default') {
        patchedCloudflareAccountId = 'platform-default';
        cfBindingChanged = true;
      } else {
        // UUID — must exist in owner's accounts.
        if (!existing.ownerId) {
          badRequest(ctx, 'Cannot bind CF account: project has no owner.');
          return;
        }
        const owner = await getUser(existing.ownerId);
        const match = (owner?.cloudflareAccounts ?? []).find((a) => a.id === requested);
        if (!match) {
          badRequest(
            ctx,
            `cloudflareAccountId "${requested}" is not in the project owner's CF accounts. Add it in /settings first or use 'platform-default'.`
          );
          return;
        }
        patchedCloudflareAccountId = requested;
        cfBindingChanged = true;
      }
    }

    // Resolve resourceLimits (per-project override). null clears the override
    // (project re-inherits owner's, else RUNTIME_PROJECT_LIMITS); a partial
    // object merges into the current effective limits (existing override, else
    // owner's, else project default) so the dashboard can send one field at a
    // time without first read-modify-writing the whole shape. Sync validation
    // already done in validateUpdate.
    let patchedResourceLimits: ResourceLimits | undefined = existing.resourceLimits;
    let resourceLimitsChanged = false;
    let resourceLimitsCleared = false;
    if (body!.resourceLimits !== undefined) {
      if (body!.resourceLimits === null) {
        // Clear override → drop the field entirely so getEffectiveProjectLimits
        // falls through to the owner's limits (or RUNTIME_PROJECT_LIMITS).
        patchedResourceLimits = undefined;
        resourceLimitsChanged = true;
        resourceLimitsCleared = true;
      } else {
        // Seed from current effective limits so omitted fields keep their
        // current value, then overlay only what the client sent. For projects
        // without an existing override, seed from owner's limits (or project
        // default) so per-deploy caps and other fields don't get lost. The
        // chain mirrors `getEffectiveProjectLimits` exactly.
        let seed: ResourceLimits;
        if (existing.resourceLimits) {
          seed = existing.resourceLimits;
        } else if (existing.ownerId) {
          const ownerForLimits = await getUser(existing.ownerId);
          seed = ownerForLimits
            ? (ownerForLimits.resourceLimits ?? RUNTIME_PROJECT_LIMITS)
            : RUNTIME_PROJECT_LIMITS;
        } else {
          seed = RUNTIME_PROJECT_LIMITS;
        }
        patchedResourceLimits = {
          ...seed,
          ...(body!.resourceLimits as Partial<ResourceLimits>),
        };
        resourceLimitsChanged = true;
      }
    }

    const updated: Project = {
      ...existing,
      name: body!.name?.trim() ?? existing.name,
      framework: body!.framework ?? existing.framework,
      engine: patchedEngine,
      engineVersion: patchedEngineVersion,
      gitSource: {
        provider: existing.gitSource.provider,
        repo: body!.repo?.trim() ?? existing.gitSource.repo,
        branch: body!.branch?.trim() ?? existing.gitSource.branch,
      },
      cloudflareAccountId: patchedCloudflareAccountId,
    };
    // Apply resourceLimits AFTER the spread so we can either overwrite (set
    // value) or explicitly delete (clear override) — the spread of `existing`
    // would otherwise preserve the old value when clearing.
    if (resourceLimitsCleared) {
      delete updated.resourceLimits;
    } else if (resourceLimitsChanged && patchedResourceLimits) {
      updated.resourceLimits = patchedResourceLimits;
    }
    const nextProjects = projects.map((p) => (p.id === id ? updated : p));
    await saveProjects(nextProjects);
    const fieldsChanged: string[] = [];
    if (body!.name !== undefined) fieldsChanged.push('name');
    if (body!.framework !== undefined) fieldsChanged.push('framework');
    if (body!.engine !== undefined) fieldsChanged.push('engine');
    if (body!.engineVersion !== undefined) fieldsChanged.push('engineVersion');
    if (body!.branch !== undefined) fieldsChanged.push('branch');
    if (body!.repo !== undefined) fieldsChanged.push('repo');
    if (cfBindingChanged) fieldsChanged.push('cloudflareAccountId');
    if (resourceLimitsChanged) fieldsChanged.push('resourceLimits');

    // Dedicated audit event for the CF binding change — carries the old +
    // new value so reviewers can see what was selected.
    if (cfBindingChanged) {
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'project.cloudflare.binding.set',
        projectId: id,
        metadata: {
          from: existing.cloudflareAccountId ?? null,
          to: updated.cloudflareAccountId ?? null,
        },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] project.cloudflare.binding.set:', err));
    }

    // Dedicated audit event for resource-limits changes — carries the old +
    // new value (or `cleared: true` when reset to owner defaults) so
    // reviewers can see what the admin changed. Persisted as JSON in the
    // audit log; surfaced in the audit-log UI like other project events.
    if (resourceLimitsChanged) {
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'project.resource_limits.set',
        projectId: id,
        metadata: resourceLimitsCleared
          ? { cleared: true, from: existing.resourceLimits ?? null }
          : { from: existing.resourceLimits ?? null, to: updated.resourceLimits ?? null },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] project.resource_limits.set:', err));
    }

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
    ctx.res.json(await withStableUrl(updated));
  });

  // ─── Scripts override ─────────────────────────────────────────────────
  //
  // Dedicated PATCH for the four script-related fields on Project. Split
  // from the main PATCH /api/projects/:id because the validation rules are
  // totally different (script-name regexes, scripts-must-contain-startScript
  // invariant) and we don't want to bloat validateUpdate. The body is the
  // FULL final state of the three fields — idempotent replace semantics,
  // matching how the dashboard's Scripts tab always sends the whole draft.

  api.patch('/api/projects/:id/scripts', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const body = ctx.body as
      | {
          customScripts?: unknown;
          buildScript?: unknown;
          installScript?: unknown;
          startScript?: unknown;
        }
      | undefined;
    if (!body) {
      badRequest(ctx, 'request body required');
      return;
    }
    // PATCH /scripts requires customScripts + startScript (full replace
    // semantics — see the comment above this route). validateScriptsFields
    // treats every field as optional, so we enforce the "required" rules
    // here after a successful parse. The helper still does the heavy
    // lifting: NAME_RE check, value validation, key-existence invariants.
    const parsed = validateScriptsFields(body);
    if (!parsed.ok) {
      badRequest(ctx, parsed.message);
      return;
    }
    if (parsed.value.customScripts === undefined) {
      badRequest(ctx, 'customScripts must be an object');
      return;
    }
    if (parsed.value.startScript === undefined) {
      badRequest(ctx, 'startScript is required');
      return;
    }
    const sanitizedScripts = parsed.value.customScripts;
    const startScript = parsed.value.startScript;
    const buildScript = parsed.value.buildScript;
    const installScript = parsed.value.installScript;

    const projects = await listProjects();
    const existing = projects.find((p) => p.id === id);
    if (!existing) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    const updated: Project = {
      ...existing,
      customScripts: sanitizedScripts,
      startScript,
      buildScript,
      installScript,
    };
    const nextProjects = projects.map((p) => (p.id === id ? updated : p));
    await saveProjects(nextProjects);
    const fieldsChanged: string[] = [];
    if (JSON.stringify(existing.customScripts) !== JSON.stringify(sanitizedScripts)) {
      fieldsChanged.push('customScripts');
    }
    if (existing.startScript !== startScript) fieldsChanged.push('startScript');
    if (existing.buildScript !== buildScript) fieldsChanged.push('buildScript');
    if (existing.installScript !== installScript) fieldsChanged.push('installScript');
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'project.update',
      projectId: id,
      metadata: {
        fieldsChanged,
        scriptCount: Object.keys(sanitizedScripts).length,
        startScript,
        buildScript: buildScript ?? '(skip)',
        installScript: installScript ?? '(default)',
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.scripts:', err));
    console.log(
      `[projects] scripts updated for ${id}: ${Object.keys(sanitizedScripts).length} scripts, start=${startScript}, build=${buildScript ?? '(skip)'}, install=${installScript ?? '(default)'}`
    );
    ctx.res.json(await withStableUrl(updated));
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
    // Resolve the final engine + engineVersion together — engine swap
    // invalidates the previous version (node's '22' isn't valid for python).
    // When the body sends engine without engineVersion, default to the new
    // engine's curated default. When the body sends engineVersion alone, it
    // must match the existing engine's allowlist.
    const finalEngine: Engine = body.engine && isValidEngine(body.engine)
      ? (body.engine as string).toLowerCase() as Engine
      : (existing.engine ?? 'node');
    let finalEngineVersion: string;
    if (body.engineVersion !== undefined && isValidEngineVersion(finalEngine, body.engineVersion)) {
      finalEngineVersion = body.engineVersion;
    } else if (body.engine !== undefined) {
      // Engine changed (or user just didn't send a version) — use the
      // new engine's default. Existing version is presumed invalid.
      finalEngineVersion = DEFAULT_ENGINE_VERSION[finalEngine];
    } else {
      // Neither field touched — preserve existing (or backfill default).
      finalEngineVersion = existing.engineVersion ?? DEFAULT_ENGINE_VERSION[finalEngine];
    }

    const updated: Project = {
      id: existing.id,
      createdAt: existing.createdAt,
      name: body.name,
      // Slug is intentionally preserved across renames — immutability keeps
      // existing stable URLs / README links working. Update via the slug-
      // migration path is out of scope (would require coordinated Ingress
      // + DNS rewrite). Defensive: existing.slug may be undefined on a legacy
      // project that hasn't been backfilled yet; fall back to slugify(name)
      // so the constraint holds without waiting for backfill to run.
      slug: existing.slug ?? slugify(body.name),
      framework: body.framework?.trim() || existing.framework,
      engine: finalEngine,
      engineVersion: finalEngineVersion,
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
    ctx.res.json(await withStableUrl(updated));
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

    // Delete the project's explicit CF DNS record FIRST so the stable URL
    // goes NXDOMAIN before k8s teardown finishes — a request that races
    // with the cascade sees NXDOMAIN rather than 404, which is a cleaner
    // "this project is gone" signal. Best-effort; failure doesn't abort
    // the rest of the cascade. (The wildcard `*.<zone>` rule that backs
    // per-deployment URLs is intentionally untouched — it serves other
    // projects' deployments.)
    if (existing.slug) {
      void deleteProjectDnsRecord(existing.slug).catch((err) =>
        console.error(`[projects] deleteProjectDnsRecord ${existing.slug}:`, err)
      );
    }

    // Remove CF Tunnel Public Hostname rules for every custom domain attached
    // to this project — on the OWNER's tunnel (per-user, not the shared
    // operator tunnel). The Ingress Host rules are torn down by
    // teardownProjectStableRouting below (it deletes the whole Ingress, which
    // covers all hostnames — stable + custom — in one shot). Tunnel rules
    // are per-hostname so we have to iterate.
    //
    // Determinate: each removal is awaited (with per-domain catch+log so one
    // failure doesn't abort the loop) so the response doesn't go back until
    // CF confirms the rules are gone. This guarantees the domain stops
    // working at the CF layer too, not just at the k8s/Ingress layer — a
    // subsequent request returns CF error 1033 (no route) instead of relying
    // on nginx's 404.
    //
    // For wildcard-covered hostnames, removeTunnelHostnameRule is a no-op
    // (no per-host rule exists); the wildcard rule stays because it's
    // account-level and may serve other projects. The k8s Ingress deletion
    // is what breaks wildcard-covered domains (nginx 404).
    //
    // The resolved CF account (M7.6: project.cloudflareAccountId → owner's
    // account or platform default) may be missing — bound account removed
    // or platform-default env not configured. In that case skip CF cleanup;
    // the tunnel was already torn down server-side, so its rules are gone.
    const projectCreds = await getProjectCloudflareCreds(existing);
    if (projectCreds) {
      for (const d of existing.customDomains ?? []) {
        await removeTunnelHostnameRule(
          projectCreds.apiToken,
          projectCreds.accountId,
          projectCreds.tunnelId,
          d.hostname
        ).catch((err) =>
          console.error(`[projects] removeTunnelHostnameRule ${d.hostname}:`, err)
        );
      }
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
        k8sTornDown: summary.k8sTornDown,
        jobsDeleted: summary.jobsDeleted,
        harborRepoDeleted: summary.harborRepoDeleted,
        ...(summary.harborError ? { harborError: summary.harborError } : {}),
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] project.delete:', err));
    console.log(
      `[projects] deleted ${id}: ${summary.deploymentsRemoved} deployments, ` +
        `${summary.k8sTornDown} k8s apps, ` +
        `${summary.jobsDeleted} build jobs, ` +
        `harbor repo ${summary.harborRepoDeleted ? 'deleted' : 'FAILED'}`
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
  k8sTornDown: number;
  jobsDeleted: number;
  /** True if Harbor image repository was deleted (or already gone). False if API call failed. */
  harborRepoDeleted: boolean;
  /** Diagnostic from a failed Harbor delete (truncated). Absent on success. */
  harborError?: string;
}

async function cascadeDeleteProject(projectId: string): Promise<CascadeSummary> {
  const BUILD_NAMESPACE = process.env.BUILD_NAMESPACE ?? 'web-deploy-build';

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

  // Tear down the project-stable Service + Ingress (they outlive individual
  // deployments by design, so the per-deployment loop above doesn't touch them).
  await teardownProjectStableRouting(projectId).catch((err) =>
    console.error(`[projects] teardownProjectStableRouting ${projectId}:`, err)
  );

  // Drop the Harbor image repository (all kaniko-pushed tags for this project)
  // so disk space is reclaimed. Idempotent: 404 is treated as success. Errors
  // are caught + logged so a broken Harbor doesn't block the rest of the
  // cascade — same fault-tolerance pattern as the k8s teardowns above.
  // The error message is captured into the cascade summary so the audit log
  // shows WHY it failed (TLS trust, wrong URL, transient net) instead of just
  // "harborRepoDeleted: false" — a bare false used to mask real config bugs.
  let harborRepoDeleted = false;
  let harborError: string | undefined;
  await deleteProjectRepository(projectId)
    .then(() => {
      harborRepoDeleted = true;
    })
    .catch((err) => {
      const cause = (err as { cause?: { message?: string } }).cause?.message;
      harborError = [err.message, cause].filter(Boolean).join(' / ').slice(0, 240);
      console.error(
        `[projects] deleteProjectRepository ${projectId}:`,
        err,
        cause ? `(cause: ${cause})` : ''
      );
    });

  // (Custom-domain tunnel rules are removed upstream in the DELETE handler
  // before this runs — see the loop in api.delete('/api/projects/:id'). The
  // Ingress Host rules are dropped by teardownProjectStableRouting below
  // since it deletes the whole Ingress object covering all hostnames.)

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
    k8sTornDown,
    jobsDeleted,
    harborRepoDeleted,
    ...(harborError ? { harborError } : {}),
  };
}
