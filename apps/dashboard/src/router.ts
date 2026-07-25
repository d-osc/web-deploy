import { createRouter, createRouterView, type Route, type RouteParams } from '@elitjs/router';
import type { VNode } from '@elitjs/core';
import { HomePage } from './pages/Home.ts';
import { LoginPage } from './pages/Login.ts';
import { LoginCallbackPage } from './pages/LoginCallback.ts';
import { TermsPage } from './pages/Terms.ts';
import { PrivacyPage } from './pages/Privacy.ts';
import { ProjectsPage } from './pages/Projects.ts';
import { ProjectCreatePage } from './pages/ProjectCreate.ts';
import { DeploymentLogsPage } from './pages/DeploymentLogs.ts';
import { UsersPage } from './pages/Users.ts';
import { AuditLogPage } from './pages/AuditLog.ts';
import { ProjectShell, type SectionKey } from './components/ProjectShell.ts';
import { OverviewPage } from './pages/project/Overview.ts';
import { DeploymentsPage } from './pages/project/Deployments.ts';
import { ProjectUsagePage } from './pages/project/Usage.ts';
import { MembersPage } from './pages/project/Members.ts';
import { EnvVarsPage } from './pages/project/EnvVars.ts';
import { ScriptsPage } from './pages/project/Scripts.ts';
import { WebhookPage } from './pages/project/Webhook.ts';
import { PreviewDeploysPage } from './pages/project/PreviewDeploys.ts';
import { NotificationsPage } from './pages/project/Notifications.ts';
import { SettingsPage as ProjectSettingsPage } from './pages/project/Settings.ts';
import { SettingsShell, type SettingsSectionKey } from './components/SettingsShell.ts';
import { SettingsCloudflarePage } from './pages/settings/Cloudflare.ts';
import { SettingsTokensPage } from './pages/settings/Tokens.ts';
import { SettingsSecurityPage } from './pages/settings/Security.ts';
import { SettingsUsagePage } from './pages/settings/Usage.ts';
import { SettingsInvitationsPage } from './pages/settings/Invitations.ts';
import { SettingsClaimAdminPage } from './pages/settings/ClaimAdmin.ts';
import { authState, isLoggedIn } from './state/auth.ts';

function requireAuth(): true | string {
  return isLoggedIn() ? true : '/login';
}

function redirectIfAuthed(): true | string {
  return isLoggedIn() ? '/projects' : true;
}

/**
 * Admin-only guard. Checks the cached /api/me result; if we haven't loaded
 * identity yet, fall through optimistically — the route component itself will
 * 403 on the first API call if the user isn't actually an admin, and the
 * apiFetch 401 handler will bounce them to /login.
 */
function requireAdmin(): true | string {
  if (!isLoggedIn()) return '/login';
  const user = authState.user.value;
  // If user is loaded, enforce; otherwise let the page render and the API
  // reject.
  return user && !user.isAdmin ? '/projects' : true;
}

/**
 * Wrap a project tab page in the sidebar shell. The shell stays mounted
 * across tab switches (URL changes drive RouterView's child swap, but the
 * shell itself is the same wrapper each time so the sidebar doesn't flicker).
 */
function projectTab(id: string, active: SectionKey, content: VNode): VNode {
  return ProjectShell({ projectId: id, active }, content);
}

/**
 * Wrap a /settings sub-page in the user-scoped sidebar shell. Same mounting
 * pattern as projectTab — the shell stays mounted across tab switches, so
 * only the content slot re-renders.
 */
function settingsTab(active: SettingsSectionKey, content: VNode): VNode {
  return SettingsShell({ active }, content);
}

const routes: Route[] = [
  { path: '/', component: () => HomePage() },
  { path: '/login', component: () => LoginPage(), beforeEnter: redirectIfAuthed },
  // OAuth callback lands here with ?token=<jwt>; must NOT be gated by requireAuth.
  { path: '/login/callback', component: (params: RouteParams) => LoginCallbackPage(params) },
  // Public legal pages — linked from the global footer. No auth gate so they
  // are reachable from the home / login pages too.
  { path: '/terms', component: () => TermsPage() },
  { path: '/privacy', component: () => PrivacyPage() },
  { path: '/projects', component: () => ProjectsPage(), beforeEnter: requireAuth },
  { path: '/projects/new', component: () => ProjectCreatePage(), beforeEnter: requireAuth },
  // Project tabs. Default landing is Overview (bare /projects/:id); the other
  // 8 are siblings. Each is wrapped in ProjectShell so the sidebar is the
  // same component instance across navigation; only the content slot swaps.
  {
    path: '/projects/:id',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'overview',
        OverviewPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/deployments',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'deployments',
        DeploymentsPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/usage',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'usage',
        ProjectUsagePage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/members',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'members',
        MembersPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/env-vars',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'env-vars',
        EnvVarsPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/scripts',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'scripts',
        ScriptsPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/webhook',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'webhook',
        WebhookPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/preview-deploys',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'preview-deploys',
        PreviewDeploysPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/notifications',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'notifications',
        NotificationsPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/projects/:id/settings',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'settings',
        ProjectSettingsPage({ projectId: params.id as string })
      ),
    beforeEnter: requireAuth,
  },
  {
    path: '/deployments/:id/logs',
    component: (params: RouteParams) => DeploymentLogsPage(params),
    beforeEnter: requireAuth,
  },
  // Project-scoped variant of the logs route — wrapped in ProjectShell so the
  // sidebar appears (matches all other /projects/:id/* pages). 'deployments'
  // is the active sidebar tab since logs live under the Deployments concept.
  // Same param name (:id) so DeploymentLogsPage works unchanged.
  {
    path: '/projects/:projectId/deployments/:id/logs',
    component: (params: RouteParams) =>
      projectTab(
        (params.projectId as string) ?? '',
        'deployments',
        DeploymentLogsPage(params),
      ),
    beforeEnter: requireAuth,
  },
  // /settings sub-routes — user-scoped sidebar layout. Cloudflare is the
  // landing tab (bare /settings); tokens / invitations / admin are siblings.
  // Each is wrapped in SettingsShell so the sidebar is the same component
  // instance across navigation; only the content slot swaps.
  {
    path: '/settings',
    component: () => settingsTab('cloudflare', SettingsCloudflarePage()),
    beforeEnter: requireAuth,
  },
  {
    path: '/settings/tokens',
    component: () => settingsTab('tokens', SettingsTokensPage()),
    beforeEnter: requireAuth,
  },
  {
    path: '/settings/security',
    component: () => settingsTab('security', SettingsSecurityPage()),
    beforeEnter: requireAuth,
  },
  {
    path: '/settings/usage',
    component: () => settingsTab('usage', SettingsUsagePage()),
    beforeEnter: requireAuth,
  },
  {
    path: '/settings/invitations',
    component: () => settingsTab('invitations', SettingsInvitationsPage()),
    beforeEnter: requireAuth,
  },
  {
    path: '/settings/admin',
    component: () => settingsTab('admin', SettingsClaimAdminPage()),
    beforeEnter: requireAuth,
  },
  { path: '/users', component: () => UsersPage(), beforeEnter: requireAdmin },
  // Audit log is visible to all authenticated users; the server filters to
  // the user's own events + visible projects. Admins get the full view.
  { path: '/audit-log', component: () => AuditLogPage(), beforeEnter: requireAuth },
];

const routerOptions = {
  mode: 'history' as const,
  base: '/',
  routes,
};

export const router = createRouter(routerOptions);
export const RouterView = createRouterView(router, routerOptions);
