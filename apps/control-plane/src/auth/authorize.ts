import type { ServerRouteContext } from '@elitjs/server';
import type { PatScope, ProjectMemberRole, User } from '@web-deploy/shared-types';
import type { AuthedRequest } from './auth-context.ts';
import { getProject } from '../db/projects.ts';
import {
  getMember,
  listProjectIdsForUser,
} from '../db/project-members.ts';

interface AuthorizeResponse {
  writeHead(status: number, headers?: Record<string, string>): unknown;
  end(body?: string): unknown;
}

/**
 * Backward-compatible shim used by 26 existing route call sites. Returns
 * true when the request has an authenticated user (resolved by
 * authMiddleware and stashed on `req.user`), false + 401 otherwise.
 *
 * New code should call `requireAuth(ctx)` or `requireProjectAccess(...)`
 * instead — they return the User directly and avoid the boolean dance.
 */
export function authorize(
  req: AuthedRequest,
  res: AuthorizeResponse,
  _secret: string
): boolean {
  if (req.user) return true;
  sendUnauthorized(res, 'missing or invalid token');
  return false;
}

function sendUnauthorized(res: AuthorizeResponse, message: string): void {
  res.writeHead(401, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'unauthorized', message }));
}

function sendForbidden(res: AuthorizeResponse, message: string): void {
  res.writeHead(403, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'forbidden', message }));
}

function sendNotFound(res: AuthorizeResponse, message: string): void {
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not_found', message }));
}

/**
 * Returns the authenticated user, or null + sends 401. New code should call
 * this and return immediately on null:
 *
 *   const user = requireAuth(ctx);
 *   if (!user) return;
 *
 * Reads from `ctx.req.user` — the slot `authMiddleware` populates. We don't
 * use `ctx.user` (also on ServerRouteContext) because the middleware can't
 * set it directly under Elit 3.7.0's Express-style middleware contract.
 */
export function requireAuth(ctx: ServerRouteContext): User | null {
  const user = (ctx.req as AuthedRequest).user;
  if (user) return user;
  sendUnauthorized(ctx.res, 'missing or invalid token');
  return null;
}

/** Like requireAuth but also requires `isAdmin`. Sends 403 if non-admin. */
export function requireAdmin(ctx: ServerRouteContext): User | null {
  const user = requireAuth(ctx);
  if (!user) return null;
  if (!user.isAdmin) {
    sendForbidden(ctx.res, 'admin role required');
    return null;
  }
  return user;
}

/**
 * Scope gate for PAT-authed requests. Returns the User on success; on failure
 * sends 403 (insufficient_scope) and returns null.
 *
 * JWT-authed requests (interactive dashboard sessions) bypass — `req.pat`
 * is null when the caller presented a JWT. PAT auth populates `req.pat` and
 * we check its `scopes` array.
 *
 *   const user = requirePatScope(ctx, 'deploy');
 *   if (!user) return;
 *
 * Combine freely with requireProjectAccess for project-scoped endpoints —
 * the 404-on-no-access should fire *before* the 403-on-wrong-scope to
 * preserve existence-hiding, so call requireProjectAccess first:
 *
 *   const user = await requireProjectAccess(ctx, id, 'collaborator');
 *   if (!user) return;
 *   if (!requirePatScope(ctx, 'deploy')) return;
 */
export function requirePatScope(
  ctx: ServerRouteContext,
  scope: PatScope
): User | null {
  const user = requireAuth(ctx);
  if (!user) return null;
  const pat = (ctx.req as AuthedRequest).pat;
  if (!pat) return user; // JWT — bypass
  if (!pat.scopes.includes(scope)) {
    ctx.res.writeHead(403, { 'Content-Type': 'application/json' });
    ctx.res.end(
      JSON.stringify({
        error: 'insufficient_scope',
        required: scope,
        held: pat.scopes,
      })
    );
    return null;
  }
  return user;
}

/**
 * Strict total order over project roles. Used by `requireProjectAccess` to
 * check `callerRole >= minRole` in one line, so a single call site expresses
 * "at least a viewer", "at least a collaborator", or "owner only" without
 * branching on equality. Keep the ranks contiguous so adding a tier later
 * (e.g. "manager" between collaborator and owner) is a one-line change.
 */
const ROLE_RANK: Record<ProjectMemberRole, number> = {
  viewer: 0,
  collaborator: 1,
  owner: 2,
};

function roleSatisfies(
  role: ProjectMemberRole,
  minRole: ProjectMemberRole
): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

/**
 * Resolve the user's role on a project. Returns 'owner' | 'collaborator' |
 * 'viewer' | null. Admins are treated as 'owner' for access purposes (so they
 * can fix broken state on any project) but their actual user record keeps
 * isAdmin true and the role they have via membership.
 *
 * The lookup is: project.ownerId === user.id → owner; else project_members
 * row → that role; else null.
 */
async function roleForProject(
  user: User,
  projectId: string
): Promise<ProjectMemberRole | null> {
  if (user.isAdmin) return 'owner';
  const project = await getProject(projectId);
  if (!project) return null;
  if (project.ownerId && project.ownerId === user.id) return 'owner';
  const member = await getMember(projectId, user.id);
  return member?.role ?? null;
}

/**
 * Auth + project-access check in one shot. Returns the User on success; on
 * failure sends the appropriate response (401 / 404 / 403) and returns null.
 *
 *   const user = await requireProjectAccess(ctx, projectId, 'viewer');
 *   if (!user) return;
 *
 * `minRole` is checked against the strict total order viewer < collaborator
 * < owner:
 *   - 'viewer'       = any project member (read-only + up)
 *   - 'collaborator' = members who can deploy + mutate config (collab + owner)
 *   - 'owner'        = only project owners
 *
 * Legacy projects without an ownerId are visible to admins only; the
 * claim-admin flow reassigns all such projects to the first admin so this
 * state is transient during initial setup.
 *
 * Note: non-existence returns 404 (not 403) so callers can't probe existence
 * of projects they don't own — they get the same response for "doesn't
 * exist" and "exists but you can't see it". The 403 path only fires for
 * members whose role is below `minRole` (existence already proven).
 */
export async function requireProjectAccess(
  ctx: ServerRouteContext,
  projectId: string,
  minRole: ProjectMemberRole
): Promise<User | null> {
  const user = requireAuth(ctx);
  if (!user) return null;

  const project = await getProject(projectId);
  if (!project) {
    sendNotFound(ctx.res, `project ${projectId} not found`);
    return null;
  }

  // Legacy project with no owner: only admins can see it until claim-admin
  // reassigns it. The role returned is null for non-admins (no access).
  if (!project.ownerId && !user.isAdmin) {
    sendNotFound(ctx.res, `project ${projectId} not found`);
    return null;
  }

  const role = await roleForProject(user, projectId);
  if (!role) {
    // Hide existence: return 404 (not 403) so callers can't probe project
    // IDs to enumerate which projects exist. The list endpoint already
    // filters by ownership, so this is defense-in-depth for callers that
    // somehow acquired an ID (logs, leaks, old links).
    sendNotFound(ctx.res, `project ${projectId} not found`);
    return null;
  }
  if (!roleSatisfies(role, minRole)) {
    sendForbidden(ctx.res, `${minRole} role required for this project`);
    return null;
  }
  return user;
}

/**
 * Convenience: return all project IDs the current user can see (as owner or
 * collaborator). Admins see all project IDs (including unowned legacy ones).
 * Used by GET /api/projects to filter the list.
 */
export async function visibleProjectIds(user: User): Promise<{
  ids: Set<string> | null;
  all: boolean;
}> {
  if (user.isAdmin) return { ids: null, all: true };
  const ids = await listProjectIdsForUser(user.id);
  return { ids: new Set(ids), all: false };
}
