import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type { ApiError } from '@web-deploy/shared-types';
import { requireAuth, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';
import {
  accept,
  decline,
  getInvitation,
  toPublicInvitation,
} from '../db/invitations.ts';
import { addMember } from '../db/project-members.ts';
import { getUser } from '../db/users.ts';

/**
 * Invitation resolution routes — called by the invitee from their Settings
 * page. Accepting adds the user to project_members with the role from the
 * invitation; declining just marks it declined.
 *
 * Authorization is enforced by username match: only the user whose username
 * matches invitation.inviteeUsername can accept/decline. This is the only
 * ownership-style check that's tight in commit 4 (others are tightened in
 * commit 5).
 */
export function registerInvitationRoutes(api: ServerRouter): void {
  // POST /api/invitations/:id/accept
  api.post(
    '/api/invitations/:id/accept',
    async (ctx: ServerRouteContext) => {
      const user = requireAuth(ctx);
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;

      const id = String(ctx.params.id ?? '');
      const inv = await getInvitation(id);
      if (!inv) {
        const err: ApiError = {
          error: 'not_found',
          message: 'invitation not found',
        };
        ctx.res.json(err, 404);
        return;
      }
      if (inv.status !== 'pending') {
        const err: ApiError = {
          error: 'bad_request',
          message: `invitation is already ${inv.status}`,
        };
        ctx.res.json(err, 400);
        return;
      }
      // Only the invitee can accept. Match by username because invitations
      // are addressed to a username string, not a user id (the user might
      // not have existed when the invitation was sent — though in commit 4
      // we do require they exist at invite time).
      if (inv.inviteeUsername.toLowerCase() !== user.username.toLowerCase()) {
        const err: ApiError = {
          error: 'forbidden',
          message: 'this invitation is addressed to a different user',
        };
        ctx.res.json(err, 403);
        return;
      }

      const accepted = await accept(id);
      if (!accepted) {
        const err: ApiError = {
          error: 'not_found',
          message: 'invitation not found',
        };
        ctx.res.json(err, 404);
        return;
      }

      // Look up the user row to attach as a member. If the user is missing
      // (deleted between invitation and accept), we surface a clear error
      // rather than create a dangling member row.
      const invitee = await getUser(user.id);
      if (!invitee) {
        const err: ApiError = {
          error: 'not_found',
          message: 'your user account was not found',
        };
        ctx.res.json(err, 404);
        return;
      }
      await addMember(inv.projectId, invitee.id, inv.role, inv.inviterUserId);
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'member.accept',
        projectId: inv.projectId,
        targetResourceId: id,
        metadata: { role: inv.role, inviterUserId: inv.inviterUserId },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] member.accept:', err));
      ctx.res.json({ invitation: toPublicInvitation(accepted) });
    }
  );

  // POST /api/invitations/:id/decline
  api.post(
    '/api/invitations/:id/decline',
    async (ctx: ServerRouteContext) => {
      const user = requireAuth(ctx);
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;

      const id = String(ctx.params.id ?? '');
      const inv = await getInvitation(id);
      if (!inv) {
        const err: ApiError = {
          error: 'not_found',
          message: 'invitation not found',
        };
        ctx.res.json(err, 404);
        return;
      }
      if (inv.status !== 'pending') {
        const err: ApiError = {
          error: 'bad_request',
          message: `invitation is already ${inv.status}`,
        };
        ctx.res.json(err, 400);
        return;
      }
      if (inv.inviteeUsername.toLowerCase() !== user.username.toLowerCase()) {
        const err: ApiError = {
          error: 'forbidden',
          message: 'this invitation is addressed to a different user',
        };
        ctx.res.json(err, 403);
        return;
      }
      const declined = await decline(id);
      if (!declined) {
        const err: ApiError = {
          error: 'not_found',
          message: 'invitation not found',
        };
        ctx.res.json(err, 404);
        return;
      }
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'member.decline',
        projectId: inv.projectId,
        targetResourceId: id,
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] member.decline:', err));
      ctx.res.json({ invitation: toPublicInvitation(declined) });
    }
  );
}
