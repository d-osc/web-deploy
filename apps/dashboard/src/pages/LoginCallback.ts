import { div, p } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { RouteParams } from '@elitjs/router';
import { router } from '../router.ts';
import { setToken, setCurrentUser, clearToken } from '../state/auth.ts';
import { api, ApiError } from '../api/client.ts';

/**
 * OAuth landing page. The server's /api/auth/oauth/:provider/callback redirects
 * here with `?token=<jwt>` (history-mode URL).
 *
 * NOTE: we read the token/error from `window.location.search` directly rather
 * than from `params` because Elit router's `getCurrentPath` in history mode
 * drops the query string (returns only pathname). The merged `{...pathParams,
 * ...queryParams}` it passes to components therefore never contains query
 * values. Reading from the URL works in both SSR and client renders since
 * window.location is available in the browser, and SSR falls through to the
 * "Finishing sign-in…" branch harmlessly (no token → no-op).
 *
 * Flow: extract token → store → fetch /api/me to populate identity → redirect
 * to /projects. On any failure (missing token, /api/me 401) we clear the token
 * and bounce back to /login.
 */
export function LoginCallbackPage(_params: RouteParams) {
  // Read URL query params directly. On the server (SSR) window is undefined,
  // so guard with typeof check — the page renders the loading state until
  // the client hydrates and the real URL is available.
  const search =
    typeof window !== 'undefined' ? window.location.search : '';
  const urlParams = new URLSearchParams(search);
  const token = urlParams.get('token') ?? '';
  const errorCode = urlParams.get('error') ?? '';
  const error = createState('');

  if (errorCode) {
    // Server-side redirect with an ?error=... flag (state_mismatch,
    // provider_error, account_deactivated, etc.). Surface it verbatim —
    // it's already a stable machine code, easier to debug than a generic
    // "no token" message.
    error.value = `Sign-in failed: ${errorCode}`;
  } else if (!token) {
    error.value = 'No token returned from OAuth provider.';
  } else {
    setToken(token);
    // Eagerly populate identity so the header doesn't flash empty after the
    // redirect. If this fails, the token is bad — fall through to login.
    void api
      .getMe()
      .then((me) => {
        setCurrentUser(me);
        router.replace('/projects');
      })
      .catch((err) => {
        clearToken();
        error.value = err instanceof ApiError ? err.message : String(err);
        // Brief delay so the user sees the error before we navigate away.
        setTimeout(() => router.replace('/login'), 2000);
      });
  }

  return div(
    { className: 'auth' },
    div(
      { className: 'auth__card' },
      reactive(error, (e) =>
        e
          ? [p({ className: 'form__error' }, e)]
          : [p({ className: 'auth__loading' }, 'Finishing sign-in…')]
      )
    )
  );
}
