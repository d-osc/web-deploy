import { div, nav, h2 } from '@elitjs/el';
import { reactive } from '@elitjs/state';
import { routerLink } from '@elitjs/router';
import type { VNode } from '@elitjs/core';
import { router } from '../router.ts';
import { api } from '../api/client.ts';
import { cacheState, readCachedProject, setCachedProject } from '../state/project-cache.ts';

export type SectionKey =
  | 'overview'
  | 'deployments'
  | 'usage'
  | 'members'
  | 'env-vars'
  | 'scripts'
  | 'webhook'
  | 'preview-deploys'
  | 'notifications'
  | 'settings';

/**
 * Single source of truth for the sidebar's nav items. Order here is order in
 * the sidebar. The `key` is also the URL segment under `/projects/:id/...`
 * (except `overview`, which lives at the bare `/projects/:id`).
 *
 * `usage` sits right after `deployments` — it's the natural "what is this
 * project costing me" follow-up to the deploy list, and frequent checkers
 * shouldn't have to scroll past Settings-shaped items to reach it.
 */
const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'deployments', label: 'Deployments' },
  { key: 'usage', label: 'Usage' },
  { key: 'members', label: 'Members' },
  { key: 'env-vars', label: 'Environment Variables' },
  { key: 'scripts', label: 'Scripts' },
  { key: 'webhook', label: 'Webhook' },
  { key: 'preview-deploys', label: 'Preview Deploys' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'settings', label: 'Settings' },
];

/**
 * Project-scoped layout: sidebar on the left, content slot on the right.
 * Every project tab page is wrapped in this so the sidebar stays mounted
 * across tab switches (URL changes, content slot re-renders via RouterView).
 *
 * Fetches the project record once, writes it to the project-cache so child
 * pages can read without refetching, and shows the project name in the
 * sidebar header. Subsequent tab switches find the cached value and skip
 * the network call.
 */
export function ProjectShell(
  props: { projectId: string; active: SectionKey },
  ...children: VNode[]
): VNode {
  const { projectId, active } = props;

  // Kick off a fetch only on cache miss. The cache is a createState under
  // the hood, so writing to it triggers the sidebar header reactive below.
  if (!readCachedProject(projectId)) {
    void api
      .getProject(projectId)
      .then((p) => setCachedProject(p))
      .catch(() => {
        // 404 / network errors leave the cache empty; the sidebar shows the
        // raw id. The page content area surfaces the real error.
      });
  }

  return div(
    { className: 'project-shell' },
    div(
      { className: 'project-sidebar' },
      reactive(cacheState, (cache) =>
        h2(
          { className: 'project-sidebar__header' },
          cache[projectId]?.name ?? projectId
        )
      ),
      reactive(router.currentRoute, (route) => {
        const base = `/projects/${projectId}`;
        return nav(
          { className: 'project-sidebar__nav' },
          ...SECTIONS.map((sec) => {
            const target = sec.key === 'overview' ? base : `${base}/${sec.key}`;
            // Elit's router strips the leading slash from route.path on init
            // (getCurrentPath does pathname.replace(base, '') with base='/'),
            // so a strict route.path === target check never matches and no
            // tab highlights. Normalise both sides before comparing.
            const norm = (p: string) => p.replace(/^\/+/, '');
            const isActive = norm(route.path) === norm(target);
            return routerLink(
              router,
              {
                to: target,
                className: `project-sidebar__link${
                  isActive ? ' project-sidebar__link--active' : ''
                }`,
              },
              sec.label
            );
          })
        );
      })
    ),
    // Mark the current tab for completeness — the active state above is
    // path-derived so they're equivalent, but `active` is the source of
    // truth passed by each page and survives any future router quirks.
    div({ className: `project-content project-content--${active}` }, ...children)
  );
}
