import { div, h1, p, a, ul, li } from 'elit/el';
import { reactive } from 'elit/state';
import { routerLink } from 'elit/router';
import { router } from '../router.ts';
import { authState } from '../state/auth.ts';

export function HomePage() {
  return div(
    { className: 'home' },
    h1({ className: 'home__title' }, 'Web Deploy'),
    p(
      { className: 'home__subtitle' },
      'Deploy web apps from git to your own Kubernetes cluster.'
    ),
    div(
      { className: 'home__status' },
      ul(
        li(routerLink(router, { to: '/projects' }, 'Projects')),
        li(
          a(
            { href: 'https://harbor.127.0.0.1.sslip.io:8443', target: '_blank' },
            'Harbor registry'
          )
        ),
        li(a({ href: '/api/health' }, 'API health'))
      )
    ),
    reactive(authState.token, (token) =>
      div(
        token
          ? []
          : [
              div(
                { className: 'home__cta' },
                routerLink(router, { to: '/login', className: 'btn btn--primary' }, 'Sign in →')
              ),
            ]
      )
    )
  );
}
