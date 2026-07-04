import { type ServerRouter, type ServerRouteContext } from 'elit/server';
import type {
  ApiError,
  CreateDomainRequest,
  Domain,
  DomainListResponse,
} from '@web-deploy/shared-types';
import {
  createDomain,
  deleteDomain,
  findDomainByHostname,
  getDomain,
  listDomainsByProject,
  updateDomain,
} from '../db/domains.ts';
import { verifyHostname } from '../dns/verify.ts';
import {
  applyVerifiedDomain,
  removeDomainFromIngress,
} from '../domain-pipeline.ts';
import { requireProjectAccess, requirePatScope } from '../auth/authorize.ts';
import { appendEvent, clientIp } from '../db/audit-log.ts';

function badRequest(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'bad_request', message };
  ctx.res.json(body, 400);
}

function notFound(ctx: ServerRouteContext, message: string): void {
  const body: ApiError = { error: 'not_found', message };
  ctx.res.json(body, 404);
}

const HOSTNAME_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i;

function isValidHostname(hostname: string): boolean {
  return HOSTNAME_RE.test(hostname);
}

function isReservedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower.endsWith('127.0.0.1.sslip.io')
    || lower.endsWith('sslip.io')
    || lower === 'localhost';
}

export function registerDomainRoutes(api: ServerRouter): void {
  api.get('/api/projects/:id/domains', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.id as string;
    if (!(await requireProjectAccess(ctx, projectId, 'viewer'))) return;
    if (!requirePatScope(ctx, 'read')) return;
    const domains = await listDomainsByProject(projectId);
    const response: DomainListResponse = { domains };
    ctx.res.json(response);
  });

  api.post('/api/projects/:id/domains', async (ctx: ServerRouteContext) => {
    const projectId = ctx.params.id as string;
    const user = await requireProjectAccess(ctx, projectId, 'collaborator');
    if (!user) return;
    if (!requirePatScope(ctx, 'write')) return;
    const body = ctx.body as CreateDomainRequest | undefined;
    const hostname = (body?.hostname ?? '').trim().toLowerCase();
    if (!hostname) {
      badRequest(ctx, 'hostname is required');
      return;
    }
    if (!isValidHostname(hostname)) {
      badRequest(ctx, `invalid hostname "${hostname}"`);
      return;
    }
    if (isReservedHostname(hostname)) {
      badRequest(ctx, 'this hostname is reserved for the platform wildcard');
      return;
    }
    const existing = await findDomainByHostname(hostname);
    if (existing) {
      badRequest(ctx, `hostname "${hostname}" is already in use`);
      return;
    }
    const domain = await createDomain(projectId, hostname);
    void appendEvent({
      actorUserId: user.id,
      actorUsername: user.username,
      action: 'domain.add',
      projectId,
      targetResourceId: domain.id,
      metadata: { hostname },
      ipAddress: clientIp(ctx.req),
    }).catch((err) => console.error('[audit] domain.add:', err));
    ctx.res.json(domain);
  });

  api.delete(
    '/api/projects/:id/domains/:domainId',
    async (ctx: ServerRouteContext) => {
      const projectId = ctx.params.id as string;
      const user = await requireProjectAccess(ctx, projectId, 'collaborator');
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;
      const domainId = ctx.params.domainId as string;
      const domain = await getDomain(domainId);
      if (!domain || domain.projectId !== projectId) {
        notFound(ctx, 'domain not found');
        return;
      }
      await deleteDomain(domainId);
      if (domain.status === 'verified') {
        void removeDomainFromIngress(projectId, domain.hostname).catch((err) =>
          console.error(`[domains] cleanup for ${domain.hostname}:`, err)
        );
      }
      void appendEvent({
        actorUserId: user.id,
        actorUsername: user.username,
        action: 'domain.remove',
        projectId,
        targetResourceId: domainId,
        metadata: { hostname: domain.hostname, wasVerified: domain.status === 'verified' },
        ipAddress: clientIp(ctx.req),
      }).catch((err) => console.error('[audit] domain.remove:', err));
      ctx.res.json({ ok: true });
    }
  );

  api.post(
    '/api/projects/:id/domains/:domainId/verify',
    async (ctx: ServerRouteContext) => {
      const projectId = ctx.params.id as string;
      const user = await requireProjectAccess(ctx, projectId, 'collaborator');
      if (!user) return;
      if (!requirePatScope(ctx, 'write')) return;
      const domainId = ctx.params.domainId as string;
      const domain = await getDomain(domainId);
      if (!domain || domain.projectId !== projectId) {
        notFound(ctx, 'domain not found');
        return;
      }
      try {
        const ok = await verifyHostname(domain.hostname, domain.verificationToken);
        if (!ok) {
          const updated = await updateDomain(domainId, {
            status: 'failed',
            sslStatus: 'failed',
            errorMessage:
              'TXT record not found or mismatch. Ensure _web-deploy.<hostname> resolves to the verification token.',
          });
          ctx.res.json(updated ?? domain);
          return;
        }
        const updated = await updateDomain(domainId, {
          status: 'verified',
          errorMessage: undefined,
          verifiedAt: new Date().toISOString(),
        });
        void appendEvent({
          actorUserId: user.id,
          actorUsername: user.username,
          action: 'domain.verify',
          projectId,
          targetResourceId: domainId,
          metadata: { hostname: domain.hostname },
          ipAddress: clientIp(ctx.req),
        }).catch((err) => console.error('[audit] domain.verify:', err));
        void applyVerifiedDomain(domainId, projectId, domain.hostname).catch(
          (err) => {
            console.error(`[domains] applyVerifiedDomain for ${domain.hostname}:`, err);
          }
        );
        ctx.res.json(updated ?? domain);
      } catch (err) {
        const updated = await updateDomain(domainId, {
          status: 'failed',
          sslStatus: 'failed',
          errorMessage: `DNS lookup failed: ${(err as Error).message}`,
        });
        ctx.res.json(updated ?? domain);
      }
    }
  );
}
