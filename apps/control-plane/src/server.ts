// MUST be first — loads .env into process.env before config.ts reads it at
// module-load time. ES module imports evaluate in source order, so this
// runs before anything below.
import './load-env.ts';
import { ServerRouter } from 'elit/server';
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
import { registerUserRoutes } from './routes/users.ts';
import { registerProjectMemberRoutes } from './routes/project-members.ts';
import { registerInvitationRoutes } from './routes/invitations.ts';
import { registerAuditLogRoutes } from './routes/audit-log.ts';
import { registerProjectRoutes } from './routes/projects.ts';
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
import { backfillProjectSlugs, listProjects } from './db/projects.ts';
import { backfillProjectDnsRecords } from './cloudflare/dns.ts';
import { hasAnyAdmin } from './db/users.ts';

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
registerUserRoutes(api);
registerProjectMemberRoutes(api);
registerInvitationRoutes(api);
registerAuditLogRoutes(api);
registerProjectRoutes(api);
registerDeploymentRoutes(api);
registerEnvVarRoutes(api);
registerWebhookRoutes(api);
registerVcsTokenRoutes(api);
registerNotificationRoutes(api);
registerGithubReposRoutes(api);
registerGitlabReposRoutes(api);
registerBitbucketReposRoutes(api);
registerZipUploadsRoutes(api);

// Backfill the slug field on any legacy projects (created before slug shipped)
// BEFORE resumeInflightDeployments attaches pollers — otherwise the first
// poller to fire `applyProjectStableRouting` could see a missing slug and
// create the stable Ingress with the wrong (projectId) host. Chained with
// .then() so order is guaranteed without blocking server boot on either call.
//
// Also runs backfillProjectDnsRecords after slugs are stable — ensures every
// project has an explicit CF DNS record for `<slug>.<zone>` (so deleting a
// project makes its URL NXDOMAIN instead of just 404'ing). Order matters:
// DNS backfill needs slugs assigned first.
void backfillProjectSlugs()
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
