import { footer, nav, span, div } from '@elitjs/el';
import { routerLink } from '@elitjs/router';
import type { VNode } from '@elitjs/core';
import { router } from '../router.ts';

/**
 * Global footer — brand line on the left, legal nav (Terms | Privacy) on the
 * right. Rendered on every page (logged in or not) as a sibling after the
 * main routed view in main.ts. Links are public routes so they work from the
 * home / login pages too. Uses routerLink so navigation is client-side (no
 * full reload) and honours history mode.
 */
export function Footer(): VNode {
  const year = new Date().getFullYear();
  return footer(
    { className: 'footer' },
    span({ className: 'footer__brand' }, `© ${year} web-deploy`),
    nav(
      { className: 'footer__nav', 'aria-label': 'Legal' },
      routerLink(router, { to: '/terms', className: 'footer__link' }, 'Terms'),
      span({ className: 'footer__sep', 'aria-hidden': 'true' }, '|'),
      routerLink(router, { to: '/privacy', className: 'footer__link' }, 'Privacy')
    ),
    // Spacer kept for narrow viewports where the nav wraps below the brand —
    // keeps the two-column collapse clean without a media query.
    div({ className: 'footer__spacer' })
  );
}
