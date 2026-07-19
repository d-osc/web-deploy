import { button, div, form, input, label, p } from '@elitjs/el';
import { bindValue, createState, reactive } from '@elitjs/state';
import type { RouteParams } from '@elitjs/router';
import { router } from '../router.ts';
import { setToken, setCurrentUser, clearToken } from '../state/auth.ts';
import { api, ApiError } from '../api/client.ts';

/** Complete a normal OAuth callback or its optional TOTP challenge. */
export function LoginCallbackPage(_params: RouteParams) {
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const params = new URLSearchParams(search);
  const token = params.get('token') ?? '';
  const challenge = params.get('challenge') ?? '';
  const errorCode = params.get('error') ?? '';
  const error = createState('');
  const code = createState('');
  const submitting = createState(false);

  async function acceptToken(value: string): Promise<void> {
    setToken(value);
    try {
      const me = await api.getMe();
      setCurrentUser(me);
      router.replace('/projects');
    } catch (err) {
      clearToken();
      error.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  async function finishTwoFactor(e: Event): Promise<void> {
    e.preventDefault();
    const value = code.value.trim();
    if (submitting.value || !/^\d{6}$/.test(value)) return;
    submitting.value = true;
    error.value = '';
    try {
      const result = await api.verifyTwoFactorLogin(challenge, value);
      await acceptToken(result.token);
    } catch (err) {
      clearToken();
      error.value = err instanceof ApiError ? err.message : String(err);
    } finally {
      submitting.value = false;
    }
  }

  if (errorCode) {
    error.value = `Sign-in failed: ${errorCode}`;
  } else if (token) {
    void acceptToken(token);
  } else if (!challenge) {
    error.value = 'No token returned from OAuth provider.';
  }

  return div(
    { className: 'auth' },
    div(
      { className: 'auth__card' },
      challenge
        ? form(
            { className: 'form', onsubmit: (e: Event) => void finishTwoFactor(e) },
            p({ className: 'auth__loading' }, 'Two-factor authentication'),
            p({ className: 'muted' }, 'Enter the six-digit code from your authenticator app.'),
            label({ className: 'form__label' }, 'Authentication code'),
            input({ className: 'form__input', inputMode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, autofocus: true, placeholder: '123456', ...bindValue(code) }),
            reactive(error, (value) => value ? p({ className: 'form__error' }, value) : null),
            reactive(submitting, (busy) => button({ className: 'btn btn--primary', type: 'submit', disabled: busy }, busy ? 'Verifying…' : 'Verify and sign in')),
          )
        : reactive(error, (value) =>
            value
              ? p({ className: 'form__error' }, value)
              : p({ className: 'auth__loading' }, 'Finishing sign-in…')
          ),
    ),
  );
}
