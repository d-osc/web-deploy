import { div, p, a, button, ul, li, span, strong, code, label, form, input, svgSvg, svgPath } from '@elitjs/el';
import { computed, createState, reactive, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type {
  CloudflareAccountSummary,
  PlatformCloudflareStatus,
} from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';
import { PageHeader, Section, SectionEmpty } from '../../components/ProjectSection.ts';

type CfState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      accounts: CloudflareAccountSummary[];
      platformDefault: PlatformCloudflareStatus | null;
    }
  | { kind: 'error'; message: string };

/**
 * Cloudflare tab — multi-account management (M7.6). Each connected account
 * gets its own cloudflared Deployment + tunnel. Projects can bind to any
 * one of them (or fall back to the platform default). Add + edit + remove
 * mutations require a `write` PAT scope server-side; plain-JWT users see
 * the panel but can't mutate. Removing an account cascades: bound projects
 * flip to the platform default and their domains reset to pending.
 */
export function SettingsCloudflarePage(): VNode {
  const cf = createState<CfState>({ kind: 'loading' });

  // cfBusy gates all CF mutations (Add, Edit, Remove) — single-flight
  // keeps the model simple and matches the rest of this page's pattern.
  // cfFormError only surfaces add errors; per-row mutations fall back to
  // alert() on failure.
  const newCfLabel = createState('');
  const newCfApiToken = createState('');
  // Wildcard base domain for the account's tunnel ingress (e.g. "myapp.com"
  // → ingress rule "*.myapp.com"). Required — the Add flow refuses to submit
  // without it. Lowercased + trimmed before submission.
  const newCfDomain = createState('');
  // Inline edit-account state. Only one account is editable at a time —
  // editingAccountId holds the in-flight account's id (or null); the row's
  // markup switches between view and edit by reactive-comparing acct.id.
  //
  // Seeding rules per field:
  //   - editingLabel, editingTunnelId: seeded with current values so the
  //     user can tweak instead of retyping.
  //   - editingApiToken, editingTunnelSecret: ALWAYS seeded empty (server
  //     never returns decrypted secrets). Empty on Save means "leave
  //     unchanged".
  const editingAccountId = createState<string | null>(null);
  const editingLabel = createState('');
  const editingApiToken = createState('');
  const editingTunnelId = createState('');
  const editingTunnelSecret = createState('');
  // Seeded with the account's current wildcard base domain. Empty input on
  // Save means "leave unchanged" — matches server semantics.
  const editingDomain = createState('');
  // Toggle: "create a new tunnel" (default) vs "adopt an existing tunnel".
  const useExistingTunnel = createState(false);
  const newCfTunnelId = createState('');
  const newCfTunnelSecret = createState('');
  const cfBusy = createState(false);
  const rotatingSecret = createState(false);
  const cfFormError = createState('');
  // Last successful rotation result, shown inline beneath the button.
  // Cleared on the next mutate (add account / rotate again / toggle adopt).
  const cfRotateResult = createState<{ tunnelName: string; cnameTarget: string } | null>(null);
  // Drives the Rotate button's disabled state — reactive over three
  // sources: rotatingSecret, API token, Tunnel ID (all required for CF
  // to authorize + locate the tunnel).
  const rotateButtonDisabled = computed(
    [rotatingSecret, newCfApiToken, newCfTunnelId],
    (busy, token, tunnelId) => busy || !token.trim() || !tunnelId.trim()
  );

  async function reloadCloudflare() {
    cf.value = { kind: 'loading' };
    try {
      // Parallel fetch — the two endpoints are independent and there's no
      // reason to serialize them. If platform-default fetch fails (e.g.
      // server older than M7.6 and the route 404s), we still surface
      // accounts.
      const [accounts, platformDefault] = await Promise.all([
        api.listCloudflareAccounts(),
        api.getPlatformDefaultCloudflare().catch(() => null),
      ]);
      cf.value = { kind: 'ready', accounts, platformDefault };
    } catch (err) {
      cf.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onAddCloudflareAccount(e: Event) {
    e.preventDefault();
    if (cfBusy.value || !newCfApiToken.value.trim()) return;
    // Domain is required — it drives the wildcard ingress rule created on
    // the tunnel (`*.<domain>`). Same gate server-side, but failing here
    // avoids the round-trip.
    const domainValue = newCfDomain.value.trim().toLowerCase();
    if (!domainValue) {
      cfFormError.value = 'Domain is required (a wildcard ingress rule *.<domain> will be created on the tunnel).';
      return;
    }
    // When the adopt toggle is on, require BOTH fields. The server also
    // enforces this, but failing client-side avoids the round-trip.
    const adoptTunnel = useExistingTunnel.value;
    if (
      adoptTunnel &&
      (!newCfTunnelId.value.trim() || !newCfTunnelSecret.value.trim())
    ) {
      cfFormError.value = 'Both Tunnel ID and Tunnel Secret are required when adopting an existing tunnel.';
      return;
    }
    cfBusy.value = true;
    cfFormError.value = '';
    try {
      await api.addCloudflareAccount(
        newCfApiToken.value.trim(),
        newCfLabel.value.trim(),
        domainValue,
        adoptTunnel
          ? {
              tunnelId: newCfTunnelId.value.trim(),
              tunnelSecret: newCfTunnelSecret.value.trim(),
            }
          : undefined
      );
      newCfApiToken.value = '';
      newCfLabel.value = '';
      newCfDomain.value = '';
      newCfTunnelId.value = '';
      newCfTunnelSecret.value = '';
      useExistingTunnel.value = false;
      cfRotateResult.value = null;
      await reloadCloudflare();
    } catch (err) {
      cfFormError.value = err instanceof ApiError ? err.message : String(err);
    } finally {
      cfBusy.value = false;
    }
  }

  /**
   * "I lost my tunnel secret" helper for the adopt-tunnel form. Calls the
   * platform to rotate the secret on CF's side via PATCH on
   * /cfd_tunnel/:id, then fills the new value into the Secret field so
   * the user can immediately proceed with Add.
   *
   * Destructive: the prior secret stops working within ~30s — any
   * cloudflared connector currently using this tunnel will disconnect
   * and must be re-provisioned. We confirm that explicitly before firing.
   */
  async function onRotateTunnelSecret() {
    if (rotatingSecret.value) return;
    const apiToken = newCfApiToken.value.trim();
    const tunnelId = newCfTunnelId.value.trim();
    if (!apiToken || !tunnelId) {
      cfFormError.value = 'Paste your API token and Tunnel ID first, then rotate.';
      return;
    }
    const cnameTarget = `${tunnelId}.cfargotunnel.com`;
    const confirmed = window.confirm(
      `Rotate this tunnel's secret?\n\n` +
        `Tunnel ID: ${tunnelId.slice(0, 8)}…\n` +
        `Hostname:  ${cnameTarget}\n\n` +
        `Cloudflare will mint a new secret and the OLD one will stop working within ~30 seconds. ` +
        `Any cloudflared connector currently using this tunnel (including one you may already be running) ` +
        `will disconnect and must be re-provisioned with the new token.\n\n` +
        `Continue?`
    );
    if (!confirmed) return;
    rotatingSecret.value = true;
    cfFormError.value = '';
    cfRotateResult.value = null;
    try {
      const result = await api.rotateCloudflareTunnelSecret(apiToken, tunnelId);
      newCfTunnelSecret.value = result.tunnelSecret;
      cfRotateResult.value = {
        tunnelName: result.tunnelName,
        cnameTarget: result.cnameTarget,
      };
      cfFormError.value = '';
    } catch (err) {
      cfFormError.value = err instanceof ApiError ? err.message : String(err);
    } finally {
      rotatingSecret.value = false;
    }
  }

  async function onRemoveCloudflareAccount(id: string, label: string) {
    // Cascade: removing an account flips every owned project bound to it
    // back to platform-default (or undefined) AND resets their custom
    // domains to pending — destructive, so confirm every time even when
    // zero projects are bound (the tunnel + Deployment are still torn
    // down).
    if (
      !confirm(
        `Remove the Cloudflare account "${label}"? Its tunnel is deleted and every project bound to it flips back to the platform default — custom domains on those projects will need re-verifying.`
      )
    )
      return;
    cfBusy.value = true;
    try {
      await api.removeCloudflareAccount(id);
      // If the in-flight edit was on this account, bail out of edit mode
      // since the row is going away.
      if (editingAccountId.value === id) {
        editingAccountId.value = null;
        editingLabel.value = '';
        editingApiToken.value = '';
        editingTunnelId.value = '';
        editingTunnelSecret.value = '';
      }
      await reloadCloudflare();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : String(err));
    } finally {
      cfBusy.value = false;
    }
  }

  /**
   * Inline edit-account flow. Seeds editable-non-secret fields (label +
   * tunnelId) with their current values; secret fields (apiToken +
   * tunnelSecret) start empty — the user only fills them when rotating.
   */
  function onStartEditAccount(acct: CloudflareAccountSummary) {
    if (cfBusy.value) return;
    editingAccountId.value = acct.id;
    editingLabel.value = acct.label || '';
    editingApiToken.value = '';
    editingTunnelId.value = acct.tunnelId;
    editingTunnelSecret.value = '';
    editingDomain.value = acct.domain || '';
  }

  function onCancelEditAccount() {
    if (cfBusy.value) return;
    editingAccountId.value = null;
    editingLabel.value = '';
    editingApiToken.value = '';
    editingTunnelId.value = '';
    editingTunnelSecret.value = '';
    editingDomain.value = '';
  }

  /**
   * Save account edits. Builds a patch containing ONLY the fields that
   * changed from the seeded values — the server treats absent fields as
   * "leave unchanged". For secret fields (apiToken, tunnelSecret), an
   * empty input is treated as unchanged (since we never seed them).
   */
  async function onSaveEditAccount(acct: CloudflareAccountSummary) {
    if (cfBusy.value) return;
    const trimmedLabel = editingLabel.value.trim();
    const trimmedTunnelId = editingTunnelId.value.trim();
    const trimmedApiToken = editingApiToken.value.trim();
    const trimmedTunnelSecret = editingTunnelSecret.value.trim();
    // Domain: trim + lowercase so the comparison matches the server's
    // normalized form. Empty stays empty (= "leave unchanged" server-side).
    const trimmedDomain = editingDomain.value.trim().toLowerCase();

    if (!trimmedLabel) return; // server would no-op; catch client-side

    const patch: {
      label?: string;
      apiToken?: string;
      tunnelId?: string;
      tunnelSecret?: string;
      domain?: string;
    } = {};
    if (trimmedLabel !== (acct.label || '')) patch.label = trimmedLabel;
    if (trimmedTunnelId !== acct.tunnelId) patch.tunnelId = trimmedTunnelId;
    // Secret fields: send only when user typed something.
    if (trimmedApiToken) patch.apiToken = trimmedApiToken;
    if (trimmedTunnelSecret) patch.tunnelSecret = trimmedTunnelSecret;
    // Domain: send only when the user typed a NEW non-empty value that
    // differs from current. Empty input = "leave unchanged" (matches
    // server semantics). To clear a wildcard entirely, the user must
    // remove + re-add the account — clearing via edit would be too easy
    // to trigger by accident.
    if (trimmedDomain && trimmedDomain !== (acct.domain || '')) {
      patch.domain = trimmedDomain;
    }

    if (
      patch.label === undefined &&
      patch.apiToken === undefined &&
      patch.tunnelId === undefined &&
      patch.tunnelSecret === undefined &&
      patch.domain === undefined
    ) {
      // Nothing actually changed — bail without a network call.
      editingAccountId.value = null;
      return;
    }

    cfBusy.value = true;
    try {
      await api.updateCloudflareAccount(acct.id, patch);
      editingAccountId.value = null;
      await reloadCloudflare();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : String(err));
    } finally {
      cfBusy.value = false;
    }
  }

  reloadCloudflare();

  return div(
    PageHeader({
      icon: CloudIcon(18),
      title: 'Cloudflare',
      subtitle: 'Tunnels for serving deployments over custom domains.',
    }),
    reactive(cf, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      return div(
        Section(
          {
            title: 'Accounts',
            subtitle: 'Connect Cloudflare accounts so projects can route custom domains through dedicated tunnels. Tokens are stored encrypted.',
          },
          // Platform-default info row — only shown when the operator has
          // configured the fallback CF account via .env.
          s.platformDefault
            ? div(
                { className: 'cf-platform-default' },
                strong('Platform default: '),
                span(
                  { className: 'muted' },
                  `configured by operator — available to all your projects. CNAME target `,
                  code(s.platformDefault.cnameTarget)
                )
              )
            : div(),
          s.accounts.length === 0
            ? SectionEmpty({
                text: s.platformDefault
                  ? 'No personal accounts added. Add one if you want custom domains on zones the platform default can’t reach.'
                  : 'No accounts added yet. Add one below to enable custom domains on your projects.',
              })
            : ul(
                { className: 'cf-account-list' },
                ...s.accounts.map((acct) =>
                  li(
                    { className: 'cf-account-row', key: acct.id },
                    div(
                      { className: 'cf-account-row__meta' },
                      reactive(editingAccountId, (editingId) =>
                        editingId === acct.id
                          ? div(
                              { className: 'cf-account-edit' },
                              label(
                                { className: 'cf-account-edit__field' },
                                span({ className: 'cf-account-edit__label' }, 'Label'),
                                input({
                                  type: 'text',
                                  className: 'cf-account-edit__input',
                                  placeholder: 'Account label',
                                  ...bindValue(editingLabel),
                                })
                              ),
                              label(
                                { className: 'cf-account-edit__field' },
                                span(
                                  { className: 'cf-account-edit__label' },
                                  'API Token',
                                  span(
                                    { className: 'cf-account-edit__hint muted' },
                                    ' (leave blank to keep current)'
                                  )
                                ),
                                input({
                                  type: 'password',
                                  className: 'cf-account-edit__input',
                                  placeholder: 'New token (kept encrypted)',
                                  autocomplete: 'off',
                                  ...bindValue(editingApiToken),
                                })
                              ),
                              label(
                                { className: 'cf-account-edit__field' },
                                span(
                                  { className: 'cf-account-edit__label' },
                                  'Domain',
                                  span(
                                    { className: 'cf-account-edit__hint muted' },
                                    ' (wildcard *.<domain> on the tunnel — leave blank to keep current)'
                                  )
                                ),
                                input({
                                  type: 'text',
                                  className: 'cf-account-edit__input',
                                  placeholder: 'e.g. myapp.com → *.myapp.com',
                                  autocomplete: 'off',
                                  ...bindValue(editingDomain),
                                })
                              ),
                              label(
                                { className: 'cf-account-edit__field' },
                                span(
                                  { className: 'cf-account-edit__label' },
                                  'Tunnel ID',
                                  span(
                                    { className: 'cf-account-edit__hint muted' },
                                    ' (must exist under this CF account)'
                                  )
                                ),
                                input({
                                  type: 'text',
                                  className: 'cf-account-edit__input',
                                  placeholder: 'Tunnel UUID',
                                  ...bindValue(editingTunnelId),
                                })
                              ),
                              label(
                                { className: 'cf-account-edit__field' },
                                span(
                                  { className: 'cf-account-edit__label' },
                                  'Tunnel Secret',
                                  span(
                                    { className: 'cf-account-edit__hint muted' },
                                    ' (64 hex chars; leave blank to keep current)'
                                  )
                                ),
                                input({
                                  type: 'password',
                                  className: 'cf-account-edit__input',
                                  placeholder: '64 hex chars',
                                  autocomplete: 'off',
                                  ...bindValue(editingTunnelSecret),
                                })
                              )
                            )
                          : div(strong(acct.label || 'Untitled account'))
                      ),
                      div(
                        { className: 'cf-account-row__ids' },
                        span(
                          { className: 'muted' },
                          'Account ',
                          code(shortenId(acct.accountId))
                        ),
                        span(
                          { className: 'muted' },
                          ' · Tunnel ',
                          code(shortenId(acct.tunnelId))
                        ),
                        span(
                          { className: 'muted' },
                          ' · CNAME ',
                          code(acct.cnameTarget)
                        ),
                        acct.domain
                          ? span(
                              { className: 'muted' },
                              ' · Wildcard ',
                              code(`*.${acct.domain}`)
                            )
                          : div()
                      )
                    ),
                    div(
                      { className: 'cf-account-row__actions' },
                      reactive(editingAccountId, (editingId) =>
                        editingId === acct.id
                          ? div(
                              { className: 'cf-account-row__edit-actions' },
                              reactive(cfBusy, (b) =>
                                button(
                                  {
                                    className: 'btn btn--sm btn--primary',
                                    onclick: () => onSaveEditAccount(acct),
                                    disabled: b,
                                  },
                                  'Save'
                                )
                              ),
                              reactive(cfBusy, (b) =>
                                button(
                                  {
                                    className: 'btn btn--sm',
                                    onclick: () => onCancelEditAccount(),
                                    disabled: b,
                                  },
                                  'Cancel'
                                )
                              )
                            )
                          : div(
                              { className: 'cf-account-row__edit-actions' },
                              reactive(cfBusy, (b) =>
                                button(
                                  {
                                    className: 'btn btn--sm',
                                    onclick: () => onStartEditAccount(acct),
                                    disabled: b,
                                  },
                                  'Edit'
                                )
                              ),
                              reactive(cfBusy, (b) =>
                                button(
                                  {
                                    className: 'btn btn--sm btn--danger',
                                    onclick: () =>
                                      onRemoveCloudflareAccount(
                                        acct.id,
                                        acct.label
                                      ),
                                    disabled: b,
                                  },
                                  'Remove'
                                )
                              )
                            )
                      )
                    )
                  )
                )
              ),
        ),
        Section(
          {
            title: 'Add account',
            subtitle: 'Adopt an existing tunnel or create a new one.',
          },
          // Add-account form.
          form(
            { onsubmit: onAddCloudflareAccount, className: 'cf-form' },
            p(
              { className: 'muted' },
              'Token needs these permissions: ',
              strong('Account → Cloudflare Tunnel → Edit'),
              ', ',
              strong('Account → Cloudflare Tunnel → Read'),
              ' (for egress analytics — without it the Usage page stays blank with a CF authz error in logs), ',
              strong('Zone → Zone → Read'),
              ', ',
              strong('User → Memberships → Read'),
              '. Create one at ',
              a(
                {
                  href: 'https://dash.cloudflare.com/profile/api-tokens',
                  target: '_blank',
                  rel: 'noreferrer',
                },
                'Cloudflare dashboard'
              ),
              '.'
            ),
            input({
              type: 'text',
              placeholder: 'Label (e.g. Personal, Work production)',
              autocomplete: 'off',
              ...bindValue(newCfLabel),
            }),
            input({
              type: 'text',
              placeholder: 'Base domain for wildcard ingress (e.g. myapp.com → *.myapp.com)',
              autocomplete: 'off',
              ...bindValue(newCfDomain),
            }),
            input({
              type: 'password',
              placeholder: 'Cloudflare API token',
              autocomplete: 'off',
              ...bindValue(newCfApiToken),
              onchange: () => {
                cfRotateResult.value = null;
              },
            }),
            label(
              { className: 'cf-adopt-toggle' },
              input({
                type: 'checkbox',
                checked: useExistingTunnel.value,
                onchange: (e: Event) => {
                  useExistingTunnel.value = (e.target as HTMLInputElement).checked;
                  cfRotateResult.value = null;
                },
              }),
              span('Use an existing tunnel (advanced)')
            ),
            reactive(useExistingTunnel, (on) =>
              on
                ? div(
                    { className: 'cf-adopt-fields' },
                    p(
                      { className: 'muted' },
                      'For tunnels you already run elsewhere. Find the Tunnel ID in the CF dashboard under ',
                      strong('Zero Trust → Networks → Tunnels'),
                      '; the Tunnel Secret (64 hex chars) is in the cloudflared config. If you can’t find it, fill in your API token + Tunnel ID above and click ',
                      strong('Rotate at Cloudflare'),
                      ' below to mint a fresh one.'
                    ),
                    input({
                      type: 'text',
                      placeholder: 'Existing Tunnel ID (UUID)',
                      autocomplete: 'off',
                      ...bindValue(newCfTunnelId),
                      onchange: () => {
                        cfRotateResult.value = null;
                      },
                    }),
                    input({
                      type: 'password',
                      placeholder: 'Tunnel Secret (64 hex chars)',
                      autocomplete: 'off',
                      ...bindValue(newCfTunnelSecret),
                    }),
                    reactive(rotateButtonDisabled, (disabled) =>
                      button(
                        {
                          type: 'button',
                          className: 'btn btn--ghost cf-rotate-btn',
                          disabled,
                          onclick: () => {
                            void onRotateTunnelSecret();
                          },
                        },
                        rotatingSecret.value ? 'Rotating…' : 'Rotate at Cloudflare'
                      )
                    ),
                    p(
                      { className: 'muted cf-rotate-hint' },
                      'Destructive: the old secret stops working within ~30s. Any cloudflared connector using this tunnel must be re-provisioned with the new token.'
                    ),
                    reactive(cfRotateResult, (r) =>
                      r
                        ? p(
                            { className: 'cf-rotate-success' },
                            'Rotated secret for ',
                            strong(r.tunnelName),
                            ' (',
                            code(r.cnameTarget),
                            '). Pasted into the Secret field above — click ',
                            strong('Add account'),
                            ' to finish.'
                          )
                        : div()
                    )
                  )
                : div()
            ),
            reactive(cfFormError, (e) =>
              e ? p({ className: 'form__error' }, e) : div()
            ),
            reactive(cfBusy, (b) =>
              button(
                { type: 'submit', disabled: b, className: 'btn btn--primary' },
                b ? 'Adding…' : 'Add account'
              )
            )
          )
        ),
      );
    })
  );
}

/**
 * Truncate a UUID-shaped id for display — CF account + tunnel ids are 32+
 * hex chars and would dominate the row if rendered whole. The full id is
 * always available in the underlying record (and on the audit log); the
 * shorten is purely cosmetic.
 */
function shortenId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 8)}…`;
}

// ─── Inline icons ────────────────────────────────────────────────────────

function CloudIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z' }),
  );
}
