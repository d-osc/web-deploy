import { createRouter, createRouterView, type Route, type RouteParams } from 'elit/router';
import type { VNode } from 'elit';
import { HomePage } from './pages/Home.ts';
import { LoginPage } from './pages/Login.ts';
import { LoginCallbackPage } from './pages/LoginCallback.ts';
import { ProjectsPage } from './pages/Projects.ts';
import { ProjectCreatePage } from './pages/ProjectCreate.ts';
import { DeploymentLogsPage } from './pages/DeploymentLogs.ts';
import { SettingsPage } from './pages/Settings.ts';
import { UsersPage } from './pages/Users.ts';
import { AuditLogPage } from './pages/AuditLog.ts';
import { ProjectShell, type SectionKey } from './components/ProjectShell.ts';
import { OverviewPage } from './pages/project/Overview.ts';
import { DeploymentsPage } from './pages/project/Deployments.ts';
import { MembersPage } from './pages/project/Members.ts';
import { EnvVarsPage } from './pages/project/EnvVars.ts';
import { ScriptsPage } from './pages/project/Scripts.ts';
import { DomainsPage } from './pages/project/Domains.ts';
import { WebhookPage } from './pages/project/Webhook.ts';
import { PreviewDeploysPage } from './pages/project/PreviewDeploys.ts';
import { NotificationsPage } from './pages/project/Notifications.ts';
import { SettingsPage as ProjectSettingsPage } from './pages/project/Settings.ts';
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

const routes: Route[] = [
  { path: '/', component: () => HomePage() },
  { path: '/login', component: () => LoginPage(), beforeEnter: redirectIfAuthed },
  // OAuth callback lands here with ?token=<jwt>; must NOT be gated by requireAuth.
  { path: '/login/callback', component: (params: RouteParams) => LoginCallbackPage(params) },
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
    path: '/projects/:id/domains',
    component: (params: RouteParams) =>
      projectTab(
        params.id as string,
        'domains',
        DomainsPage({ projectId: params.id as string })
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
  { path: '/settings', component: () => SettingsPage(), beforeEnter: requireAuth },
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
