import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type { AuditLogListResponse } from '@web-deploy/shared-types';
import { listEvents, type ListFilter } from '../db/audit-log.ts';
import { requireAuth, requirePatScope, visibleProjectIds } from '../auth/authorize.ts';

/**
 * GET /api/audit-log — paginated, filterable audit log.
 *
 * Visibility:
 *   - Admins see all events.
 *   - Non-admins see events where actorUserId === self OR projectId is in
 *     the user's visible-project set (owned + member-of). Events with no
 *     projectId (auth, PAT, user-admin) are visible only when self-caused.
 *
 * Filters are AND'd together:
 *   ?projectId=<id>     exact match
 *   ?actorUserId=<id>   exact match
 *   ?action=<substr>    case-insensitive substring (e.g. "project.")
 *   ?limit=<n>          default 100, max 500
 *   ?cursor=<iso>       next-page cursor (oldest timestamp from prior page)
 *
 * Non-admins passing a projectId they can't see get an empty list (not 404 —
 * matches the existence-hidden posture used elsewhere).
 */
export function registerAuditLogRoutes(api: ServerRouter): void {
  api.get('/api/audit-log', async (ctx: ServerRouteContext) => {
    const user = requireAuth(ctx);
    if (!user) return;
    if (!requirePatScope(ctx, 'read')) return;

    // Parse querystring from the raw URL. elit gives us ctx.params for path
    // segments but no typed query object for GET requests, so we follow the
    // pattern from routes/deployments.ts:153.
    const url = new URL(ctx.req.url ?? '', 'http://localhost');
    const limitStr = url.searchParams.get('limit') ?? undefined;
    let limit: number | undefined;
    if (limitStr !== undefined) {
      const n = Number(limitStr);
      if (!Number.isFinite(n) || n <= 0) {
        ctx.res.json(
          { error: 'bad_request', message: 'limit must be a positive number' },
          400
        );
        return;
      }
      limit = n;
    }

    const filter: ListFilter = {
      projectId: url.searchParams.get('projectId') ?? undefined,
      actorUserId: url.searchParams.get('actorUserId') ?? undefined,
      action: url.searchParams.get('action') ?? undefined,
      limit,
      cursor: url.searchParams.get('cursor') ?? undefined,
      viewerUserId: user.id,
    };

    if (user.isAdmin) {
      // Admin path: no project-visibility filter.
      const result = await listEvents(filter);
      const response: AuditLogListResponse = result;
      ctx.res.json(response);
      return;
    }

    // Non-admin: build the visible-project allowlist. `visibleProjectIds`
    // returns { ids: null, all: true } for admins (handled above) so we
    // always have a real Set here.
    const view = await visibleProjectIds(user);
    filter.visibleProjectIds = view.ids ?? new Set<string>();
    const result = await listEvents(filter);
    const response: AuditLogListResponse = result;
    ctx.res.json(response);
  });
}
