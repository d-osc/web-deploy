import { header, nav, h1, button, div, img, span, svgSvg, svgCircle, svgLine, svgPath } from '@elitjs/el';
import { routerLink } from '@elitjs/router';
import { reactive, computed } from '@elitjs/state';
import type { VNode, Child } from '@elitjs/core';
import { router } from '../router.ts';
import { authState, clearToken } from '../state/auth.ts';
import { themeState, toggleTheme } from '../state/theme.ts';

/**
 * Does `target` match the current path? `/` only matches itself (else every
 * route would mark Home active). Other targets match exact OR nested — so
 * /projects is active on /projects, /projects/new, /projects/:id, etc.
 */
function isPathActive(currentPath: string, target: string): boolean {
  if (target === '/') return currentPath === '/';
  return currentPath === target || currentPath.startsWith(target + '/');
}

/**
 * Build a nav <a> with the active class applied when its target matches the
 * current route. Wraps routerLink — the root tag is always <a>, so only the
 * className + children update across re-renders (no Elit root-tag lock quirk).
 */
function navLink(currentPath: string, to: string, ...children: Child[]): VNode {
  const isActive = isPathActive(currentPath, to);
  return routerLink(
    router,
    {
      to,
      className: isActive ? 'header__nav-link header__nav-link--active' : 'header__nav-link',
    },
    ...children
  );
}

// Sun icon — shown when the current theme is dark (click → switch to light).
// Stroke uses currentColor so the icon inherits .header__theme-toggle's text
// color (muted by default, full text on hover). Inline SVG (not unicode
// glyphs) so it renders crisply on every platform and responds to currentColor.
function SunIcon(): VNode {
  return svgSvg(
    {
      width: 16,
      height: 16,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgCircle({ cx: 12, cy: 12, r: 5 }),
    svgLine({ x1: 12, y1: 1, x2: 12, y2: 3 }),
    svgLine({ x1: 12, y1: 21, x2: 12, y2: 23 }),
    svgLine({ x1: 4.22, y1: 4.22, x2: 5.64, y2: 5.64 }),
    svgLine({ x1: 18.36, y1: 18.36, x2: 19.78, y2: 19.78 }),
    svgLine({ x1: 1, y1: 12, x2: 3, y2: 12 }),
    svgLine({ x1: 21, y1: 12, x2: 23, y2: 12 }),
    svgLine({ x1: 4.22, y1: 19.78, x2: 5.64, y2: 18.36 }),
    svgLine({ x1: 18.36, y1: 5.64, x2: 19.78, y2: 4.22 })
  );
}

// Moon icon — shown when the current theme is light (click → switch to dark).
function MoonIcon(): VNode {
  return svgSvg(
    {
      width: 16,
      height: 16,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    // Standard crescent moon path (Feather icons).
    svgPath({ d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' })
  );
}

export function Header() {
  return header(
    { className: 'header' },
    routerLink(router, { to: '/' },
      img({
        className: 'header__brand',
        src: '/public/favicon.svg',
        alt: 'web-deploy',
        width: 32,
        height: 32,
      })
    ),
    nav(
      { className: 'header__nav' },
      // Home link — wrap in a reactive on currentRoute so the active class
      // updates on every navigation. Root tag is always <a> (routerLink), so
      // only className changes between renders — no root-tag lock quirk.
      reactive(router.currentRoute, (route) =>
        navLink(route?.path ?? '/', '/', 'Home')
      ),
      // Authenticated nav block — combine user + current route into one
      // derived state so a single reactive() fires on EITHER change. Elit's
      // reactive() takes a single state, and nested reactive() doesn't
      // propagate updates (documented quirk), so we can't layer a
      // currentRoute reactive inside the authState.user one. computed()
      // merges them cleanly.
      reactive(
        computed(
          [authState.user, router.currentRoute],
          (user, route) => ({ user, path: route?.path ?? '/' })
        ),
        ({ user, path }) =>
          div(
            user
              ? [
                  navLink(path, '/projects', 'Projects'),
                  navLink(path, '/settings', 'Settings'),
                  navLink(path, '/audit-log', 'Audit log'),
                  // Users link is admin-only — stable <div> root (the
                  // root-tag quirk: returning [] vs [<a>] can lock the
                  // reactive root and drop later swaps).
                  div(user.isAdmin ? [navLink(path, '/users', 'Users')] : [])
                ]
              : []
          )
      ),
      // Theme toggle — global UI control, visible on every page (logged in
      // or not). Lives at the TOP level of the nav, not nested inside the
      // auth reactive — Elit's reactive() doesn't propagate updates to
      // reactives nested inside another reactive's callback (the inner
      // subscription fires but elementRef never gets set after the outer's
      // first render, so updateElement early-returns). Keeping this as a
      // sibling reactive avoids that bug entirely.
      reactive(themeState.theme, (t) =>
        span(
          { className: 'header__theme-slot' },
          button(
            {
              className: 'header__theme-toggle',
              onclick: toggleTheme,
              title: t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
              'aria-label': 'Toggle color theme',
            },
            t === 'dark' ? SunIcon() : MoonIcon()
          )
        )
      ),
      // Elit's reactive() locks its root tag from the first render — if the
      // callback returns an <a> on the first pass and a <div> on a later
      // pass, the swap is silently dropped and the nav never updates. Wrap
      // every branch in a stable <div> root so only the *children* change.
      reactive(authState.user, (u) =>
        div(
          { className: 'header__user-slot' },
          u
            ? div(
                { className: 'header__user' },
                u.avatarUrl
                  ? img({
                      src: u.avatarUrl,
                      alt: '',
                      className: 'avatar avatar--sm',
                      width: 20,
                      height: 20,
                    })
                  : span(),
                span({ className: 'header__username' }, u.username),
                u.isAdmin ? span({ className: 'badge badge--admin' }, 'admin') : span(),
                button(
                  {
                    className: 'header__signout',
                    onclick: () => {
                      clearToken();
                      router.push('/');
                    },
                  },
                  'Sign out'
                )
              )
            : // Same quirk applies to the inner reactive: wrap in a stable
              // <div> so it can swap between "Sign in" link and "…" pending
              // text freely.
              reactive(authState.token, (token) =>
                div(
                  token
                    ? span({ className: 'header__user header__user--pending' }, '…')
                    : routerLink(router, { to: '/login' }, 'Sign in')
                )
              )
        )
      )
    )
  );
}
