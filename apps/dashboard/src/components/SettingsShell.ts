import { div, nav, h2 } from '@elitjs/el';
import { reactive } from '@elitjs/state';
import { routerLink } from '@elitjs/router';
import type { VNode } from '@elitjs/core';
import { router } from '../router.ts';

export type SettingsSectionKey =
  | 'cloudflare'
  | 'tokens'
  | 'security'
  | 'usage'
  | 'invitations'
  | 'admin';

/**
 * Single source of truth for the sidebar's nav items. Order here is order
 * in the sidebar. The `key` matches the URL segment under `/settings/...`
 * (except `cloudflare`, which lives at the bare `/settings`).
 *
 * Why these five:
 *   - cloudflare   — every user can connect CF accounts; most-visited tab.
 *   - tokens       — PAT management for CLI auth; second most-visited.
 *   - usage        — per-user resource quotas (memory/CPU/disk/network).
 *                    Visible to all users so they can self-diagnose a
 *                    "quota_exceeded" deploy error without an admin's help.
 *   - invitations  — project invites; only interesting when pending, but
 *                    keeping it visible lets users self-serve declines
 *                    instead of guessing where the list went.
 *   - admin        — claim-admin bootstrap; only useful on fresh installs
 *                    but the page itself surfaces appropriate messaging
 *                    ("already admin" / "fresh install") so it's fine to
 *                    leave in the menu permanently.
 */
const SECTIONS: { key: SettingsSectionKey; label: string }[] = [
  { key: 'cloudflare', label: 'Cloudflare' },
  { key: 'tokens', label: 'Access Tokens' },
  { key: 'security', label: 'Security' },
  { key: 'usage', label: 'Usage' },
  { key: 'invitations', label: 'Invitations' },
  { key: 'admin', label: 'Admin' },
];

/**
 * User-scoped layout: sidebar on the left, content slot on the right.
 * Mirrors ProjectShell's pattern so tab switches stay cheap (sidebar
 * stays mounted, only the content slot re-renders via RouterView).
 *
 * Difference vs ProjectShell: there's no remote fetch here — every
 * settings tab loads its own data on mount. The shell is purely a
 * layout + nav wrapper, so it doesn't need a cache or loading state.
 */
export function SettingsShell(
  props: { active: SettingsSectionKey },
  ...children: VNode[]
): VNode {
  const { active } = props;

  return div(
    { className: 'settings-shell' },
    div(
      { className: 'settings-sidebar' },
      h2({ className: 'settings-sidebar__header' }, 'Settings'),
      reactive(router.currentRoute, (route) => {
        const base = '/settings';
        return nav(
          { className: 'settings-sidebar__nav' },
          ...SECTIONS.map((sec) => {
            const target = sec.key === 'cloudflare' ? base : `${base}/${sec.key}`;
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
                className: `settings-sidebar__link${
                  isActive ? ' settings-sidebar__link--active' : ''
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
    div({ className: `settings-content settings-content--${active}` }, ...children)
  );
}
