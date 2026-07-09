import { div, h1, h2, h3, p, a, span, svgSvg, svgPath } from '@elitjs/el';
import { reactive } from '@elitjs/state';
import { routerLink } from '@elitjs/router';
import type { VNode } from '@elitjs/core';
import { router } from '../router.ts';
import { authState } from '../state/auth.ts';

/**
 * Landing page. Marketing-style hero + terminal mockup + feature grid + how
 * it works + footer CTA. Auth-aware: primary CTA flips between "Get started"
 * (logged out → /login) and "View your projects" (logged in → /projects) so
 * returning users skip the marketing pitch.
 *
 * Terminal mockup stays dark in both themes — matches `.logs__viewport` in
 * DeploymentLogs.ts (terminal convention).
 */

// ─── Feature icons (Feather-style, stroke=currentColour → theme-aware) ───
function GitPushIcon(): VNode {
  return svgSvg(
    {
      width: 22,
      height: 22,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }),
    svgPath({ d: 'M17 8l-5-5-5 5' }),
    svgPath({ d: 'M12 3v12' })
  );
}

function LiveLogsIcon(): VNode {
  return svgSvg(
    {
      width: 22,
      height: 22,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    // Terminal/prompt chevron + underscore
    svgPath({ d: 'M4 17l6-6-6-6' }),
    svgPath({ d: 'M12 19h8' })
  );
}

function CustomDomainIcon(): VNode {
  return svgSvg(
    {
      width: 22,
      height: 22,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z' }),
    svgPath({ d: 'M2 12h20' }),
    svgPath({ d: 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z' })
  );
}

export function HomePage() {
  return div(
    { className: 'home' },
    // ─── Hero ───────────────────────────────────────────────────────────
    div(
      { className: 'home__hero' },
      div({ className: 'home__eyebrow' }, 'Open-source · self-hosted'),
      h1({ className: 'home__title' }, 'Ship web apps in seconds.'),
      p(
        { className: 'home__subtitle' },
        'Deploy from git to your own Kubernetes cluster. Live build logs, automatic TLS, custom domains — no vendor lock-in.'
      ),
      // Auth-aware CTA row
      reactive(authState.token, (token) =>
        div(
          { className: 'home__actions' },
          routerLink(
            router,
            {
              to: token ? '/projects' : '/login',
              className: 'btn btn--primary home__cta-primary',
            },
            token ? 'View your projects →' : 'Get started →'
          ),
          a(
            { href: '#how-it-works', className: 'btn home__cta-secondary' },
            'See how it works'
          )
        )
      )
    ),

    // ─── Terminal mockup ────────────────────────────────────────────────
    div(
      { className: 'home__terminal' },
      div(
        { className: 'home__terminal-bar' },
        span({ className: 'home__terminal-dot home__terminal-dot--red' }),
        span({ className: 'home__terminal-dot home__terminal-dot--yellow' }),
        span({ className: 'home__terminal-dot home__terminal-dot--green' }),
        span({ className: 'home__terminal-title' }, 'web-deploy — bash')
      ),
      div(
        { className: 'home__terminal-body' },
        div(
          { className: 'home__terminal-line' },
          span({ className: 'home__terminal-prompt' }, '$'),
          span('git push origin main')
        ),
        div(
          { className: 'home__terminal-line home__terminal-line--muted' },
          'remote: Enumerating objects: 100% (45/45), done.'
        ),
        div(
          { className: 'home__terminal-line home__terminal-line--muted' },
          'remote: Counting objects: 100% (45/45), done.'
        ),
        div(
          { className: 'home__terminal-line' },
          span({ className: 'home__terminal-check' }, '✓'),
          span('Build queued'),
          span({ className: 'home__terminal-time' }, '00:01')
        ),
        div(
          { className: 'home__terminal-line' },
          span({ className: 'home__terminal-check' }, '✓'),
          span('Installing dependencies'),
          span({ className: 'home__terminal-time' }, '00:18')
        ),
        div(
          { className: 'home__terminal-line' },
          span({ className: 'home__terminal-check' }, '✓'),
          span('Building'),
          span({ className: 'home__terminal-time' }, '00:42')
        ),
        div(
          { className: 'home__terminal-line' },
          span({ className: 'home__terminal-check' }, '✓'),
          span('Image pushed to Harbor'),
          span({ className: 'home__terminal-time' }, '01:03')
        ),
        div(
          { className: 'home__terminal-line home__terminal-line--success' },
          span({ className: 'home__terminal-check' }, '✓'),
          span('Deployed →'),
          span({ className: 'home__terminal-url' }, 'myapp.wd.dev')
        ),
        div(
          { className: 'home__terminal-line' },
          span({ className: 'home__terminal-cursor' }, '▌')
        )
      )
    ),

    // ─── Feature grid ───────────────────────────────────────────────────
    div(
      { className: 'home__features' },
      div(
        { className: 'home__feature' },
        div({ className: 'home__feature-icon' }, GitPushIcon()),
        h3({ className: 'home__feature-title' }, 'Git push to deploy'),
        p(
          { className: 'home__feature-desc' },
          'Connect a GitHub, GitLab, or Bitbucket repo. Every push to main triggers a build — no manual deploys.'
        )
      ),
      div(
        { className: 'home__feature' },
        div({ className: 'home__feature-icon' }, LiveLogsIcon()),
        h3({ className: 'home__feature-title' }, 'Live build logs'),
        p(
          { className: 'home__feature-desc' },
          'Watch your build stream in real time over WebSocket. No refresh, no polling, no surprises.'
        )
      ),
      div(
        { className: 'home__feature' },
        div({ className: 'home__feature-icon' }, CustomDomainIcon()),
        h3({ className: 'home__feature-title' }, 'Custom domains + TLS'),
        p(
          { className: 'home__feature-desc' },
          "Bring your own domain. Automatic TLS via Let's Encrypt, wildcard support, HTTP→HTTPS redirects."
        )
      )
    ),

    // ─── How it works ───────────────────────────────────────────────────
    div(
      { className: 'home__how', id: 'how-it-works' },
      h2({ className: 'home__section-title' }, 'How it works'),
      div(
        { className: 'home__steps' },
        div(
          { className: 'home__step' },
          div({ className: 'home__step-num' }, '1'),
          h3({ className: 'home__step-title' }, 'Connect repo'),
          p(
            { className: 'home__step-desc' },
            'Pick a repo, choose your framework, set env vars. Build settings are detected automatically.'
          )
        ),
        div(
          { className: 'home__step' },
          div({ className: 'home__step-num' }, '2'),
          h3({ className: 'home__step-title' }, 'Push to main'),
          p(
            { className: 'home__step-desc' },
            'A build starts in seconds — install, build, push to Harbor, roll out on your cluster.'
          )
        ),
        div(
          { className: 'home__step' },
          div({ className: 'home__step-num' }, '3'),
          h3({ className: 'home__step-title' }, 'Live in seconds'),
          p(
            { className: 'home__step-desc' },
            'Your app rolls out behind your ingress, live at your domain with TLS. Preview deploys for every PR.'
          )
        )
      )
    ),

    // ─── Footer CTA ─────────────────────────────────────────────────────
    reactive(authState.token, (token) =>
      div(
        { className: 'home__footer-cta' },
        h2(
          { className: 'home__footer-cta-title' },
          token ? 'Ship something new.' : 'Ready to ship?'
        ),
        p(
          { className: 'home__footer-cta-sub' },
          token
            ? 'Create a new project and deploy in under a minute.'
            : 'Connect your git provider and deploy your first app in under a minute.'
        ),
        div(
          { className: 'home__footer-cta-actions' },
          routerLink(
            router,
            {
              to: token ? '/projects/new' : '/login',
              className: 'btn btn--primary',
            },
            token ? 'New project →' : 'Get started →'
          )
        )
      )
    )
  );
}
