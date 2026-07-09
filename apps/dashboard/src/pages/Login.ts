import { div, h1, p, button, a } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { OAuthProvider, PublicConfigResponse } from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';

/**
 * Provider metadata for the sign-in button. Label + brand color + brief help
 * text. Keeping this client-side (not from /api/config) because the set of
 * providers is small and the labels/color are purely a UI concern.
 */
const PROVIDER_META: Record<OAuthProvider, { label: string; hint: string }> = {
  github: { label: 'Sign in with GitHub', hint: 'Uses your GitHub login + email' },
  google: { label: 'Sign in with Google', hint: 'Google workspace or personal account' },
};

export function LoginPage() {
  const config = createState<PublicConfigResponse | null>(null);
  const loadError = createState('');

  // Fetch /api/config on mount — we need `oauthProviders` to know which
  // buttons to render. This is the one unauthenticated endpoint we call.
  void api
    .getPublicConfig()
    .then((c) => {
      config.value = c;
    })
    .catch((err) => {
      loadError.value = err instanceof ApiError ? err.message : String(err);
    });

  function signInWith(provider: OAuthProvider) {
    // Full-page navigation to the OAuth start endpoint. The server sets a
    // state cookie and 302s to the provider; the callback eventually lands
    // the user at /#/login/callback?token=<jwt>.
    window.location.href = `/api/auth/oauth/${provider}/start`;
  }

  return div(
    { className: 'auth' },
    div(
      { className: 'auth__card' },
      h1({ className: 'auth__title' }, 'web-deploy'),
      p({ className: 'auth__subtitle' }, 'Sign in to manage your projects'),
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
        return c.oauthProviders.map((provider) => {
          const meta = PROVIDER_META[provider];
          return div(
            { className: 'auth__provider' },
            button(
              {
                className: `btn btn--primary auth__provider-btn auth__provider-btn--${provider}`,
                onclick: () => signInWith(provider),
              },
              meta.label
            ),
            p({ className: 'auth__provider-hint' }, meta.hint)
          );
        });
      }),
      p(
        { className: 'auth__footer' },
        a({ href: '/api/health' }, 'server status')
      )
    )
  );
}
