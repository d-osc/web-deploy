import { a, button, code, div, form, img, input, label, p, span, svgPath, svgSvg } from '@elitjs/el';
import { bindValue, createState, reactive } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { TwoFactorSetupResponse, TwoFactorStatusResponse } from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';
import { authState, setCurrentUser } from '../../state/auth.ts';

type SecurityState =
  | { kind: 'loading' }
  | { kind: 'ready'; status: TwoFactorStatusResponse; setup: TwoFactorSetupResponse | null }
  | { kind: 'error'; message: string };

export function SettingsSecurityPage(): VNode {
  const state = createState<SecurityState>({ kind: 'loading' });
  const codeValue = createState('');
  const busy = createState(false);
  const formError = createState('');

  void api.getTwoFactorStatus()
    .then((status) => { state.value = { kind: 'ready', status, setup: null }; })
    .catch((err) => { state.value = { kind: 'error', message: String(err) }; });

  async function beginSetup(): Promise<void> {
    if (busy.value) return;
    busy.value = true;
    formError.value = '';
    try {
      const setup = await api.setupTwoFactor();
      state.value = { kind: 'ready', status: { enabled: false, pending: true }, setup };
    } catch (err) {
      formError.value = message(err);
    } finally { busy.value = false; }
  }

  async function enable(e: Event): Promise<void> {
    e.preventDefault();
    if (busy.value || !/^\d{6}$/.test(codeValue.value.trim())) return;
    busy.value = true;
    formError.value = '';
    try {
      const status = await api.enableTwoFactor(codeValue.value.trim());
      state.value = { kind: 'ready', status, setup: null };
      codeValue.value = '';
      if (authState.user.value) setCurrentUser({ ...authState.user.value, twoFactorEnabled: true });
    } catch (err) { formError.value = message(err); }
    finally { busy.value = false; }
  }

  async function disable(e: Event): Promise<void> {
    e.preventDefault();
    if (busy.value || !/^\d{6}$/.test(codeValue.value.trim())) return;
    busy.value = true;
    formError.value = '';
    try {
      const status = await api.disableTwoFactor(codeValue.value.trim());
      state.value = { kind: 'ready', status, setup: null };
      codeValue.value = '';
      if (authState.user.value) setCurrentUser({ ...authState.user.value, twoFactorEnabled: false });
    } catch (err) { formError.value = message(err); }
    finally { busy.value = false; }
  }

  return div(
    PageHeader({ icon: shieldIcon(), title: 'Security', subtitle: 'Protect your account with a second verification step.' }),
    reactive(state, (current) => {
      if (current.kind === 'loading') return p({ className: 'muted' }, 'Loading security settings…');
      if (current.kind === 'error') return p({ className: 'form__error' }, current.message);
      return Section(
        {
          title: 'Two-factor authentication',
          subtitle: current.status.enabled
            ? 'Enabled — an authenticator code is required after OAuth sign-in.'
            : 'Use any TOTP authenticator app to generate a six-digit code.',
        },
        current.status.enabled
          ? enabledForm(disable, codeValue, busy, formError)
          : current.setup
            ? setupForm(current.setup, enable, codeValue, busy, formError)
            : div(
                p({ className: 'muted' }, 'Add another layer of protection if your OAuth account or session is compromised.'),
                button({ className: 'btn btn--primary', type: 'button', onclick: () => void beginSetup() }, 'Set up authenticator'),
                reactive(formError, (e) => e ? p({ className: 'form__error' }, e) : null),
              ),
      );
    }),
  );
}

function setupForm(
  setup: TwoFactorSetupResponse,
  onSubmit: (e: Event) => Promise<void>,
  codeValue: ReturnType<typeof createState<string>>,
  busy: ReturnType<typeof createState<boolean>>,
  error: ReturnType<typeof createState<string>>,
): VNode {
  return form(
    { className: 'form', onsubmit: (e: Event) => void onSubmit(e) },
    p({}, 'Scan this QR code with your authenticator app:'),
    div(
      { className: 'two-factor-qr' },
      img({
        className: 'two-factor-qr__image',
        src: setup.qrCodeDataUrl,
        width: 240,
        height: 240,
        alt: 'QR code for two-factor authentication setup',
      }),
    ),
    p({ className: 'muted' }, 'You can also open the authenticator link or enter the setup key manually:'),
    a({ href: setup.otpauthUri, className: 'btn btn--secondary' }, 'Open authenticator app'),
    div({ className: 'token-created__value' }, code({}, setup.secret)),
    label({ className: 'form__label' }, 'Confirm the six-digit code'),
    input({ className: 'form__input', inputMode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '123456', ...bindValue(codeValue) }),
    reactive(error, (e) => e ? p({ className: 'form__error' }, e) : null),
    reactive(busy, (b) => button({ className: 'btn btn--primary', type: 'submit', disabled: b }, b ? 'Verifying…' : 'Enable two-factor authentication')),
  );
}

function enabledForm(
  onSubmit: (e: Event) => Promise<void>,
  codeValue: ReturnType<typeof createState<string>>,
  busy: ReturnType<typeof createState<boolean>>,
  error: ReturnType<typeof createState<string>>,
): VNode {
  return form(
    { className: 'form', onsubmit: (e: Event) => void onSubmit(e) },
    div({ className: 'status-line' }, span({ className: 'badge badge--ok' }, 'Enabled')),
    label({ className: 'form__label' }, 'Authenticator code required to disable'),
    input({ className: 'form__input', inputMode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '123456', ...bindValue(codeValue) }),
    reactive(error, (e) => e ? p({ className: 'form__error' }, e) : null),
    reactive(busy, (b) => button({ className: 'btn btn--danger', type: 'submit', disabled: b }, b ? 'Disabling…' : 'Disable two-factor authentication')),
  );
}

function message(err: unknown): string {
  return err instanceof ApiError ? err.message : String(err);
}

function shieldIcon(): VNode {
  return svgSvg({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2 },
    svgPath({ d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z' }),
    svgPath({ d: 'm9 12 2 2 4-4' }),
  );
}
