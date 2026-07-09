import { type ServerRouter, type ServerRouteContext } from '@elitjs/server';
import type {
  ApiError,
  NotificationStatus,
  NotificationSetRequest,
} from '@web-deploy/shared-types';
import { listProjects } from '../db/projects.ts';
import {
  getNotificationConfig,
  saveNotificationConfig,
  deleteNotificationConfig,
} from '../db/notifications.ts';
import { encrypt } from '../crypto/aes.ts';
import { requireProjectAccess, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

function notFound(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'not_found', message };
  ctx.res.json(err, 404);
}

function badRequest(ctx: ServerRouteContext, message: string): void {
  const err: ApiError = { error: 'bad_request', message };
  ctx.res.json(err, 400);
}

function looksLikeSlackUrl(url: string): boolean {
  return /^https:\/\/hooks\.slack\.com\/services\//i.test(url) ||
    /^https:\/\/[a-z0-9-]+\.slack\.com\/api\/webhooks\//i.test(url);
}

function looksLikeDiscordUrl(url: string): boolean {
  return /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(url);
}

export function registerNotificationRoutes(api: ServerRouter): void {
  // GET /api/projects/:id/notifications — JWT-authed. Returns whether each
  // channel is configured. Never returns the raw webhook URLs.
  api.get('/api/projects/:id/notifications', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    if (!(await requireProjectAccess(ctx, id, 'viewer'))) return;
    if (!requirePatScope(ctx, 'read')) return;
    const projects = await listProjects();
    const project = projects.find((p) => p.id === id);
    if (!project) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    const stored = await getNotificationConfig(id);
    const status: NotificationStatus = {
      slackConfigured: Boolean(stored?.encryptedSlackUrl),
      discordConfigured: Boolean(stored?.encryptedDiscordUrl),
    };
    ctx.res.json(status);
  });

  // PUT /api/projects/:id/notifications — JWT-authed. Stores the encrypted
  // webhook URLs. Pass an empty string or omit a field to leave it unchanged;
  // pass null to clear it. (Currently we only support replace-one; clients
  // always re-send both fields with whichever they want set.)
  api.put('/api/projects/:id/notifications', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const projects = await listProjects();
    const project = projects.find((p) => p.id === id);
    if (!project) {
      notFound(ctx, `project ${id} not found`);
      return;
    }
    const body = ctx.body as Partial<NotificationSetRequest> | undefined;
    const slackRaw = body?.slackUrl;
    const discordRaw = body?.discordUrl;

    // Validate non-empty values. Empty strings are treated as "clear".
    if (typeof slackRaw === 'string' && slackRaw.length > 0 && !looksLikeSlackUrl(slackRaw)) {
      badRequest(ctx, 'slackUrl must be a https://hooks.slack.com/services/… or https://<workspace>.slack.com/api/webhooks/… URL');
      return;
    }
    if (typeof discordRaw === 'string' && discordRaw.length > 0 && !looksLikeDiscordUrl(discordRaw)) {
      badRequest(ctx, 'discordUrl must be a https://discord.com/api/webhooks/… URL');
      return;
    }

    const encryptedSlack =
      typeof slackRaw === 'string' && slackRaw.length > 0 ? encrypt(slackRaw) : null;
    const encryptedDiscord =
      typeof discordRaw === 'string' && discordRaw.length > 0 ? encrypt(discordRaw) : null;

    await saveNotificationConfig(id, encryptedSlack, encryptedDiscord);
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'notification.set',
      projectId: id,
      metadata: {
        slackConfigured: Boolean(encryptedSlack),
        discordConfigured: Boolean(encryptedDiscord),
      },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] notification.set:', err));
    const status: NotificationStatus = {
      slackConfigured: Boolean(encryptedSlack),
      discordConfigured: Boolean(encryptedDiscord),
    };
    ctx.res.json(status);
  });

  // DELETE /api/projects/:id/notifications — JWT-authed. Clears all stored
  // webhook URLs for the project.
  api.delete('/api/projects/:id/notifications', async (ctx: ServerRouteContext) => {
    const id = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, id, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    await deleteNotificationConfig(id);
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'notification.clear',
      projectId: id,
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] notification.clear:', err));
    ctx.res.writeHead(204);
    ctx.res.end();
  });
}
