import { div, p } from 'elit/el';
import { createState, reactive } from 'elit/state';
import type { RouteParams } from 'elit/router';
import { router } from '../router.ts';
import { setToken, setCurrentUser, clearToken } from '../state/auth.ts';
import { api, ApiError } from '../api/client.ts';

/**
 * OAuth landing page. The server's /api/auth/oauth/:provider/callback redirects
 * here with `?token=<jwt>` in the hash (e.g. `/#/login/callback?token=...`).
 * The router parses the hash and passes the token via `params.token`.
 *
 * Flow: extract token → store → fetch /api/me to populate identity → redirect
 * to /projects. On any failure (missing token, /api/me 401) we clear the token
 * and bounce back to /login.
 */
export function LoginCallbackPage(params: RouteParams) {
  const token = (params.token as string | undefined) ?? '';
  const errorCode = (params.error as string | undefined) ?? '';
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
