import { div, h1, h2, p, button, a, span, img, svgSvg, svgPath } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { OAuthProvider, PublicConfigResponse } from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';

/**
 * Sign-in page. Split layout — brand panel on the left (headline + mini
 * terminal mockup + trust badges), auth card on the right (logo + provider
 * buttons). The brand panel hides on narrow viewports; the card stays usable.
 *
 * Provider buttons get inline SVG icons (GitHub mark + 4-color Google G) so
 * users recognise their provider instantly. Clicking a button flips it into
 * a pending state (spinner, disabled) for the brief moment before the OAuth
 * redirect — matches the rest of the app's "nothing happens silently" rule.
 *
 * The mini terminal stays dark in both themes — same convention as the home
 * page mockup and `.logs__viewport` (terminal = dark, full stop).
 */

const PROVIDER_META: Record<OAuthProvider, { label: string; hint: string }> = {
  github: { label: 'Continue with GitHub', hint: 'Uses your GitHub login + email' },
  google: { label: 'Continue with Google', hint: 'Google workspace or personal account' },
};

// Official GitHub mark (single-color, fills with currentColor so it adapts to
// button text colour in both themes).
function GitHubIcon(): VNode {
  return svgSvg(
    { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
    svgPath({
      d: 'M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z',
    })
  );
}

// Google "G" — official 4-color mark. Multicolor is part of the brand
// recognition, so we keep the four hardcoded fills (not currentColor).
function GoogleIcon(): VNode {
  return svgSvg(
    { width: 18, height: 18, viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    svgPath({ d: 'M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z', fill: '#4285F4' }),
    svgPath({ d: 'M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z', fill: '#34A853' }),
    svgPath({ d: 'M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z', fill: '#FBBC05' }),
    svgPath({ d: 'M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z', fill: '#EA4335' })
  );
}

// Small check for trust badges.
function CheckIcon(): VNode {
  return svgSvg(
    {
      width: 12,
      height: 12,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 3,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M20 6L9 17l-5-5' })
  );
}

export function LoginPage() {
  const config = createState<PublicConfigResponse | null>(null);
  const loadError = createState('');
  // Provider the user just clicked — flips that button into pending state
  // (spinner, disabled) while we wait for the OAuth 302 to land. The redirect
  // is a full-page navigation, so this state is short-lived; if it ever
  // doesn't resolve (network stall), the user can click again after the
  // spinner is gone (we reset on next click attempt via disabled flag).
  const pending = createState<OAuthProvider | null>(null);

  void api
    .getPublicConfig()
    .then((c) => {
      config.value = c;
    })
    .catch((err) => {
      loadError.value = err instanceof ApiError ? err.message : String(err);
    });

  function signInWith(provider: OAuthProvider) {
    if (pending.value !== null) return; // one redirect at a time
    pending.value = provider;
    // Full-page navigation to the OAuth start endpoint. The server sets a
    // state cookie and 302s to the provider; the callback eventually lands
    // the user at /login/callback?token=<jwt>.
    window.location.href = `/api/auth/oauth/${provider}/start`;
  }

  return div(
    { className: 'auth' },
    // ─── Brand panel (left, hidden on narrow viewpts) ──────────────────
    div(
      { className: 'auth__brand' },
      div(
        { className: 'auth__brand-inner' },
        span({ className: 'auth__brand-eyebrow' }, 'Open-source · self-hosted'),
        h1({ className: 'auth__brand-title' }, 'Ship web apps in seconds.'),
        p(
          { className: 'auth__brand-sub' },
          'Deploy from git to your own Kubernetes cluster. Live build logs, automatic TLS, custom domains — no vendor lock-in.'
        ),
        // ─── Mini terminal (dark in both themes — terminal convention) ──
        div(
          { className: 'auth__terminal' },
          div(
            { className: 'auth__terminal-bar' },
            span({ className: 'auth__terminal-dot auth__terminal-dot--red' }),
            span({ className: 'auth__terminal-dot auth__terminal-dot--yellow' }),
            span({ className: 'auth__terminal-dot auth__terminal-dot--green' }),
            span({ className: 'auth__terminal-title' }, 'web-deploy — bash')
          ),
          div(
            { className: 'auth__terminal-body' },
            div(
              { className: 'auth__terminal-line' },
              span({ className: 'auth__terminal-prompt' }, '$'),
              span('git push origin main')
            ),
            div(
              { className: 'auth__terminal-line' },
              span({ className: 'auth__terminal-check' }, '✓'),
              span('Building'),
              span({ className: 'auth__terminal-time' }, '00:42')
            ),
            div(
              { className: 'auth__terminal-line auth__terminal-line--success' },
              span({ className: 'auth__terminal-check' }, '✓'),
              span('Deployed →'),
              span({ className: 'auth__terminal-url' }, 'myapp.wd.dev')
            )
          )
        ),
        // ─── Trust badges ──────────────────────────────────────────────
        div(
          { className: 'auth__trust' },
          div({ className: 'auth__trust-item' }, CheckIcon(), span('Self-hosted')),
          div({ className: 'auth__trust-item' }, CheckIcon(), span('Open-source')),
          div({ className: 'auth__trust-item' }, CheckIcon(), span('No vendor lock-in'))
        )
      )
    ),

    // ─── Auth card (right) ─────────────────────────────────────────────
    div(
      { className: 'auth__card-wrap' },
      div(
        { className: 'auth__card' },
        // Logo mark + wordmark — establishes brand identity the moment the
        // page mounts. Favicon SVG doubles as the logo (same asset used in
        // the header).
        div(
          { className: 'auth__logo' },
          img({
            src: '/public/favicon.svg',
            alt: '',
            width: 28,
            height: 28,
            className: 'auth__logo-mark',
          }),
          span({ className: 'auth__logo-text' }, 'Web Deploy')
        ),
        h2({ className: 'auth__title' }, 'Sign in'),
        p({ className: 'auth__subtitle' }, 'to manage your projects'),
        reactive(loadError, (err) =>
          err ? [p({ className: 'form__error' }, err)] : []
        ),
        reactive(config, (c) => {
          if (!c) return [p({ className: 'auth__loading' }, 'Loading sign-in options…')];
          if (c.oauthProviders.length === 0) {
            return [
              p(
                { className: 'form__error' },
                'No OAuth providers are configured on the server. Set OAUTH_GITHUB_CLIENT_ID (+ SECRET) and/or OAUTH_GOOGLE_CLIENT_ID in .env, then restart.'
              ),
            ];
          }
          // Each provider button is its own reactive(pending, ...) so it
          // re-renders independently when pending flips. Root tag is always
          // <button> across renders, so the reactive() root-tag lock quirk
          // doesn't bite here.
          return c.oauthProviders.map((provider) => {
            const meta = PROVIDER_META[provider];
            return reactive(pending, (p) => {
              const isPending = p === provider;
              const anyPending = p !== null;
              return button(
                {
                  className: `btn auth__provider-btn auth__provider-btn--${provider}` +
                    (isPending ? ' auth__provider-btn--pending' : ''),
                  onclick: () => signInWith(provider),
                  disabled: anyPending,
                  'aria-busy': isPending ? 'true' : 'false',
                },
                isPending
                  ? span({ className: 'auth__spinner', 'aria-hidden': 'true' })
                  : provider === 'github'
                    ? GitHubIcon()
                    : GoogleIcon(),
                span({ className: 'auth__provider-label' }, isPending ? 'Redirecting…' : meta.label)
              );
            });
          });
        }),
        p(
          { className: 'auth__footer' },
          a({ href: '/api/health' }, 'server status')
        )
      )
    )
  );
}
