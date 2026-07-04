import { header, nav, a, h1, button, div, img, span } from 'elit/el';
import { routerLink } from 'elit/router';
import { reactive } from 'elit/state';
import { router } from '../router.ts';
import { authState, clearToken } from '../state/auth.ts';

export function Header() {
  return header(
    { className: 'header' },
    h1({ className: 'header__brand' }, 'web-deploy'),
    nav(
      { className: 'header__nav' },
      routerLink(router, { to: '/' }, 'Home'),
      // Only show authenticated routes when there's a token in localStorage.
      // The user record itself may still be loading — that's fine, the link
      // target will trigger a 401 and bounce to /login if the token is bad.
      reactive(authState.token, (token) =>
        div(
          token
            ? [
                routerLink(router, { to: '/projects' }, 'Projects'),
                routerLink(router, { to: '/settings' }, 'Settings'),
                routerLink(router, { to: '/audit-log' }, 'Audit log'),
                // Users link is admin-only; show it when /api/me says we're admin.
                reactive(authState.user, (u) =>
                  u?.isAdmin ? [routerLink(router, { to: '/users' }, 'Users')] : []
                ),
              ]
            : []
        )
      ),
      reactive(authState.user, (u) => {
        if (!u) {
          return reactive(authState.token, (token) =>
            token
              ? span({ className: 'header__user header__user--pending' }, '…')
              : routerLink(router, { to: '/login' }, 'Sign in')
          );
        }
        return div(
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
        );
      }),
      a({ href: 'https://harbor.127.0.0.1.sslip.io:8443', target: '_blank' }, 'Harbor')
    )
  );
}
