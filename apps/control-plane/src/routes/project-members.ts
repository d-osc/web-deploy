import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  ProjectMember,
  ProjectMemberInviteRequest,
  ProjectMemberListResponse,
  ProjectMemberRole,
} from '@web-deploy/shared-types';
import { requireAuth, requirePatScope, requireProjectAccess } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import {
  addMember,
  listMembers,
  removeMember,
  updateRole,
  type StoredMember,
} from '../db/project-members.ts';
import { getUser, findByUsername } from '../db/users.ts';
import { getProject } from '../db/projects.ts';
import {
  createInvitation,
  listPendingForProject,
  toPublicInvitation,
} from '../db/invitations.ts';

/**
 * Enrich a stored member with display fields from the users table.
 * If the user row is missing (deleted), we keep the member row but show
 * the raw userId — this makes data integrity issues visible rather than
 * silently hiding the orphaned member.
 */
async function enrichMember(m: StoredMember): Promise<ProjectMember> {
  const user = await getUser(m.userId);
  return {
    id: m.id,
    projectId: m.projectId,
    userId: m.userId,
    username: user?.username ?? `<deleted:${m.userId}>`,
    displayName: user?.displayName,
    avatarUrl: user?.avatarUrl,
    role: m.role,
    addedBy: m.addedBy,
    createdAt: m.createdAt,
  };
}

/**
 * Register project member + invitations routes.
 *
 * Access gates (close the auth hole that used to live here — pre-viewer-slice
 * these handlers did `requireAuth + getProject` and let any signed-in user
 * invite / remove / role-change on any project they knew the ID of):
 *   GET    /members                — viewer+   (read)
 *   POST   /members (invite)       — owner only
 *   PATCH  /members/:userId        — owner only
 *   DELETE /members/:userId        — owner only, OR self-removal (any member)
 *
 * The last-owner guard applies to both DELETE (remove) and PATCH (demote):
 * a project must always retain at least one active owner.
 */
export function registerProjectMemberRoutes(api: ServerRouter): void {
  // GET /api/projects/:id/members — accepted members + pending invitations.
  api.get(
    '/api/projects/:id/members',
    async (ctx: ServerRouteContext) => {
      const projectId = String(ctx.params.id ?? '');
      if (!(await requireProjectAccess(ctx, projectId, 'viewer'))) return;
      if (!requirePatScope(ctx, 'read')) return;

      const stored = await listMembers(projectId);
      const members = await Promise.all(stored.map(enrichMember));
      const pending = await listPendingForProject(projectId);
      const response: ProjectMemberListResponse = { members };
      // Pending invitations ride along so the UI can show "invited (pending)"
      // in the same view without a second request.
      ctx.res.json({ ...response, pendingInvitations: pending.map(toPublicInvitation) });
    }
  );

  // POST /api/projects/:id/members — invite by username. Creates a pending
  // invitation; the invitee must accept before they're added as a member.
  // (Direct addMember is reserved for the OAuth-callback path and claim-admin
  // — invitations are the only way humans join a project they didn't create.)
  api.post(
    '/api/projects/:id/members',
    async (ctx: ServerRouteContext) => {
      const projectId = String(ctx.params.id ?? '');
      const user = await requireProjectAccess(ctx, projectId, 'owner');
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;

      // requireProjectAccess verified existence; fetch for the name to embed
      // in the invitation record (shown to the invitee in their pending list).
      const project = await getProject(projectId);
      if (!project) {
        const err: ApiError = {
          error: 'not_found',
          message: 'project not found',
        };
        ctx.res.json(err, 404);
        return;
      }

      const body = ctx.body as ProjectMemberInviteRequest | undefined;
      const inviteeUsername =
        typeof body?.username === 'string' ? body.username.trim() : '';
      if (!inviteeUsername) {
        const err: ApiError = {
          error: 'bad_request',
          message: 'username is required',
        };
        ctx.res.json(err, 400);
        return;
      }
      const role: ProjectMemberRole =
        body?.role === 'owner'
          ? 'owner'
          : body?.role === 'viewer'
            ? 'viewer'
            : 'collaborator';

      // Don't invite yourself.
      if (
        inviteeUsername.toLowerCase() === user.username.toLowerCase()
      ) {
        const err: ApiError = {
          error: 'bad_request',
          message: 'cannot invite yourself',
        };
        ctx.res.json(err, 400);
        return;
      }

      // Invitee must already have an account — we match by username so the
      // user appears in the members list immediately on accept. Email-based
      // invitations are a future slice.
      const invitee = await findByUsername(inviteeUsername);
      if (!invitee) {
        const err: ApiError = {
          error: 'not_found',
          message: `no user named '${inviteeUsername}' — ask them to sign in first`,
        };
        ctx.res.json(err, 404);
        return;
      }

      const stored = await createInvitation({
        projectId,
        projectName: project.name,
        inviterUserId: user.id,
        inviterUsername: user.username,
        inviteeUsername: invitee.username,
        role,
      });
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'member.invite',
        projectId,
        targetUserId: invitee.id,
        targetResourceId: stored.id,
        metadata: { inviteeUsername: invitee.username, role },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] member.invite:', err));
      ctx.res.json({ invitation: toPublicInvitation(stored) });
    }
  );

  // PATCH /api/projects/:id/members/:userId — change a member's role.
  // Body: { role: 'owner' | 'collaborator' | 'viewer' }. Owner-only. Cannot
  // demote the last remaining owner (parallel guard to DELETE's last-owner
  // check — otherwise a PATCH could orphan a project just as easily).
  api.patch(
    '/api/projects/:id/members/:userId',
    async (ctx: ServerRouteContext) => {
      const projectId = String(ctx.params.id ?? '');
      const userId = String(ctx.params.userId ?? '');
      const user = await requireProjectAccess(ctx, projectId, 'owner');
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;

      const body = ctx.body as { role?: unknown } | undefined;
      const role: ProjectMemberRole =
        body?.role === 'owner'
          ? 'owner'
          : body?.role === 'viewer'
            ? 'viewer'
            : 'collaborator';

      // Snapshot previous role for the audit diff + last-owner check.
      const members = await listMembers(projectId);
      const before = members.find((m) => m.userId === userId);
      if (!before) {
        const err: ApiError = {
          error: 'not_found',
          message: 'member not found',
        };
        ctx.res.json(err, 404);
        return;
      }
      const owners = members.filter((m) => m.role === 'owner');
      if (before.role === 'owner' && role !== 'owner' && owners.length <= 1) {
        const err: ApiError = {
          error: 'bad_request',
          message:
            'cannot demote the last owner — promote another member first',
        };
        ctx.res.json(err, 400);
        return;
      }
      await updateRole(projectId, userId, role);
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'member.role_change',
        projectId,
        targetUserId: userId,
        metadata: { from: before.role, to: role },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] member.role_change:', err));
      ctx.res.json({ updated: true });
    }
  );

  // DELETE /api/projects/:id/members/:userId — remove a member from the
  // project. Owner-only, except self-removal is allowed for any role (a
  // viewer can leave). Removing the last owner is rejected — projects must
  // always have an owner.
  api.delete(
    '/api/projects/:id/members/:userId',
    async (ctx: ServerRouteContext) => {
      const user = requireAuth(ctx);
      if (!user) return;
      const projectId = String(ctx.params.id ?? '');
      const userId = String(ctx.params.userId ?? '');

      // Owner-only for removing others; any member can remove themselves.
      // Modeled inline because `requireProjectAccess` doesn't have a "self"
      // clause — we'd otherwise have to fake it with a sentinel minRole.
      const isSelf = userId === user.id;
      if (isSelf) {
        if (!(await requireProjectAccess(ctx, projectId, 'viewer'))) return;
      } else {
        if (!(await requireProjectAccess(ctx, projectId, 'owner'))) return;
      }
      if (!requirePatScope(ctx, 'write')) return;

      const members = await listMembers(projectId);
      const existing = members.find((m) => m.userId === userId);
      if (!existing) {
        const err: ApiError = {
          error: 'not_found',
          message: 'member not found',
        };
        ctx.res.json(err, 404);
        return;
      }
      const owners = members.filter((m) => m.role === 'owner');
      if (existing.role === 'owner' && owners.length <= 1) {
        const err: ApiError = {
          error: 'bad_request',
          message:
            'cannot remove the last owner — transfer ownership first or delete the project',
        };
        ctx.res.json(err, 400);
        return;
      }
      await removeMember(projectId, userId);
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'member.remove',
        projectId,
        targetUserId: userId,
        metadata: { wasRole: existing.role, self: isSelf },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] member.remove:', err));
      ctx.res.json({ removed: true });
    }
  );
}

// Re-export for callers that need to add an owner during project creation
// without going through the invitation flow.
export { addMember };
