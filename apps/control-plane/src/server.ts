// MUST be first — loads .env into process.env before config.ts reads it at
// module-load time. ES module imports evaluate in source order, so this
// runs before anything below.
import './load-env.ts';
import { ServerRouter } from '@elitjs/server';
import './raw-body-patch.ts';
import { cors } from './middleware/cors.ts';
import { logger } from './middleware/logger.ts';
import { authMiddleware } from './auth/middleware.ts';
import { config } from './config.ts';
import { registerHealthRoutes } from './routes/health.ts';
import { registerConfigRoutes } from './routes/config.ts';
import { registerOauthRoutes } from './routes/oauth.ts';
import { registerClaimAdminRoutes } from './routes/claim-admin.ts';
import { registerMeRoutes } from './routes/me.ts';
import { registerTwoFactorRoutes } from './routes/two-factor.ts';
import { registerUserRoutes } from './routes/users.ts';
import { registerProjectMemberRoutes } from './routes/project-members.ts';
import { registerInvitationRoutes } from './routes/invitations.ts';
import { registerAuditLogRoutes } from './routes/audit-log.ts';
import { registerProjectRoutes } from './routes/projects.ts';
import { registerCustomDomainRoutes } from './routes/custom-domains.ts';
import { registerUserCloudflareRoutes } from './routes/user-cloudflare.ts';
import { registerDeploymentRoutes } from './routes/deployments.ts';
import { registerEnvVarRoutes } from './routes/env-vars.ts';
import { registerWebhookRoutes } from './routes/webhooks.ts';
import { registerVcsTokenRoutes } from './routes/vcs-tokens.ts';
import { registerNotificationRoutes } from './routes/notifications.ts';
import { registerGithubReposRoutes } from './routes/github-repos.ts';
import { registerGitlabReposRoutes } from './routes/gitlab-repos.ts';
import { registerBitbucketReposRoutes } from './routes/bitbucket-repos.ts';
import { registerZipUploadsRoutes } from './routes/zip-uploads.ts';
import { resumeInflightDeployments } from './build-pipeline.ts';
import {
  backfillProjectSlugs,
  backfillCustomDomainsToPending,
  backfillProjectCloudflareBinding,
  resolveMigratedProjectCloudflareBinding,
  listProjects,
} from './db/projects.ts';
import { backfillProjectDnsRecords } from './cloudflare/dns.ts';
import { hasAnyAdmin, getUser, migrateUserCloudflareToAccounts, seedUserResourceUsage } from './db/users.ts';
import { startNetworkMeter } from './quotas/network-meter.ts';
import { startMetricsScraper } from './quotas/metrics-scraper.ts';

export const api = new ServerRouter();

api.use(cors());
api.use(logger());
// Resolve the bearer token (JWT or PAT) → User on every HTTP request, before
// routes run. Per-route authorize()/requireAuth() then reads ctx.user.
api.use(authMiddleware(config.jwtSecret));

registerHealthRoutes(api);
registerConfigRoutes(api);
registerOauthRoutes(api);
registerClaimAdminRoutes(api);
registerMeRoutes(api);
registerTwoFactorRoutes(api);
registerUserRoutes(api);
registerProjectMemberRoutes(api);
registerInvitationRoutes(api);
registerAuditLogRoutes(api);
registerProjectRoutes(api);
registerCustomDomainRoutes(api);
registerUserCloudflareRoutes(api);
registerDeploymentRoutes(api);
registerEnvVarRoutes(api);
registerWebhookRoutes(api);
registerVcsTokenRoutes(api);
registerNotificationRoutes(api);
registerGithubReposRoutes(api);
registerGitlabReposRoutes(api);
registerBitbucketReposRoutes(api);
registerZipUploadsRoutes(api);

// Boot chain — order-sensitive migrations + backfills. Chained with .then()
// so order is guaranteed without blocking server boot on any single call.
//
// 1. migrateUserCloudflareToAccounts — M7.6 one-shot: converts each user's
//    pre-refactor single-account CF fields into the new cloudflareAccounts[]
//    array shape. MUST run first so account UUIDs exist before projects try
//    to bind to them. Idempotent via data shape (users with cloudflareAccounts
//    are skipped).
// 1b. seedUserResourceUsage — quota system: stamps a zeroed `resourceUsage`
//    (networkBytesThisMonth=0, networkMonthAnchor=now) on every user who
//    lacks it. Idempotent — users with the field are skipped. Required for
//    the lazy monthly reset + CF Analytics accumulator to work; without it,
//    `readNetworkUsage` falls back to ad-hoc zeros which would bypass the
//    network quota gate.
// 2. backfillProjectCloudflareBinding — marks projects needing binding via the
//    M76_MARKER on their custom domains (separate from the M7.5 marker so both
//    migrations are independently idempotent).
// 3. resolveMigratedProjectCloudflareBinding — stamps project.cloudflareAccountId
//    = '<owner-first-account-id>' for every project carrying the marker. Needs
//    the owner-lookup closure because db/projects.ts is dependency-free (no
//    User imports).
// 4. backfillCustomDomainsToPending — M7.5: flips domains wired to the old
//    shared operator tunnel back to `pending` with a reconnect message.
//    Idempotent via M75_MARKER. Runs after the M7.6 binding resolvers so any
//    subsequent code that reads customDomains sees the migrated shape.
// 5. backfillProjectSlugs — assigns slugs to legacy projects (pre-slug field).
//    Runs before resumeInflightDeployments attaches pollers — otherwise the
//    first poller could see a missing slug and create the stable Ingress with
//    the wrong (projectId) host.
// 6. backfillProjectDnsRecords — ensures every project has an explicit CF DNS
//    record for `<slug>.<zone>` (deleting a project NXDOMAINs instead of 404).
//    Needs slugs assigned first.
//
// resumeInflightDeployments runs last in .finally() — once data is shaped, the
// build-pipeline pollers can safely re-attach.
void migrateUserCloudflareToAccounts()
  .catch((err) => console.error('[server] migrateUserCloudflareToAccounts failed:', err))
  .then(() => seedUserResourceUsage())
  .catch((err) => console.error('[server] seedUserResourceUsage failed:', err))
  .then(() => backfillProjectCloudflareBinding())
  .catch((err) => console.error('[server] backfillProjectCloudflareBinding failed:', err))
  .then(() =>
    resolveMigratedProjectCloudflareBinding(async (ownerId: string): Promise<string | null> => {
      const owner = await getUser(ownerId);
      return owner?.cloudflareAccounts?.[0]?.id ?? null;
    })
  )
  .catch((err) => console.error('[server] resolveMigratedProjectCloudflareBinding failed:', err))
  .then(() => backfillCustomDomainsToPending())
  .catch((err) => console.error('[server] backfill custom domains failed:', err))
  .then(() => backfillProjectSlugs())
  .then(() => listProjects())
  .then((projects) =>
    backfillProjectDnsRecords(
      projects.map((p) => p.slug).filter((s): s is string => typeof s === 'string' && s.length > 0)
    )
  )
  .catch((err) => console.error('[server] backfill failed:', err))
  .finally(() => {
    void resumeInflightDeployments().catch((err) =>
      console.error('[server] resumeInflightDeployments failed:', err)
    );
    // Kick off the network-egress meter after migrations: it reads
    // `user.resourceUsage` which `seedUserResourceUsage` stamps above, so
    // it must run after that migration lands. Fire-and-forget — the meter
    // owns its own hourly interval + error isolation.
    startNetworkMeter();
    // Same pattern for the actual-usage scraper (metrics-server snapshots).
    // Reads `resourceUsage` too, so it shares the same "must run after
    // migrations" constraint.
    startMetricsScraper();
  });

// Bootstrap hint: if no admin exists, surface the claim token on boot so the
// operator can complete first-time setup. Fire-and-forget; if the users DB
// read fails the rest of the server still comes up.
void hasAnyAdmin()
  .then((hasAdmin) => {
    if (hasAdmin) return;
    const source = process.env.WEB_DEPLOY_ADMIN_CLAIM_TOKEN
      ? '(from WEB_DEPLOY_ADMIN_CLAIM_TOKEN env var)'
      : '(auto-generated — set WEB_DEPLOY_ADMIN_CLAIM_TOKEN to pin)';
    console.warn(
      `[bootstrap] No admin user yet. Run \`web-deploy claim-admin <token>\` after logging in to claim the admin role.\n` +
        `            Admin claim token: ${config.adminClaimToken} ${source}`
    );
  })
  .catch((err) =>
    console.error('[bootstrap] hasAnyAdmin check failed:', err)
  );
