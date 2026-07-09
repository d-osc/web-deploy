import {
  div,
  h1,
  h2,
  p,
  a,
  button,
  input,
  form,
  ul,
  li,
  span,
  strong,
  code,
  label,
} from '@elitjs/el';
import { computed, createState, reactive, bindValue, bindChecked } from '@elitjs/state';
import type {
  Invitation,
  PatScope,
  PersonalAccessToken,
  PatCreateResponse,
  CloudflareAccountSummary,
  PlatformCloudflareStatus,
} from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';
import {
  authState,
  setCurrentUser,
  setToken,
} from '../state/auth.ts';

type PatState =
  | { kind: 'loading' }
  | { kind: 'ready'; tokens: PersonalAccessToken[]; created: PatCreateResponse | null }
  | { kind: 'error'; message: string };

type InviteState =
  | { kind: 'loading' }
  | { kind: 'ready'; invitations: Invitation[] }
  | { kind: 'error'; message: string };

type CfState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      accounts: CloudflareAccountSummary[];
      platformDefault: PlatformCloudflareStatus | null;
    }
  | { kind: 'error'; message: string };

export function SettingsPage() {
  const pats = createState<PatState>({ kind: 'loading' });
  const invites = createState<InviteState>({ kind: 'loading' });
  const cf = createState<CfState>({ kind: 'loading' });

  // New-PAT form state
  const newPatName = createState('');
  const patCreating = createState(false);
  const patFormError = createState('');
  // Scope checkboxes. `read` is always granted (server enforces) so it's not
  // shown as a toggle — it's understood. The three below are independent; no
  // scope implies another. Presets set them all at once.
  const scopeDeploy = createState(false);
  const scopeWrite = createState(false);
  const scopeAdmin = createState(false);

  function applyPreset(preset: 'ci' | 'automation' | 'readonly'): void {
    if (preset === 'ci') {
      scopeDeploy.value = true;
      scopeWrite.value = false;
      scopeAdmin.value = false;
    } else if (preset === 'automation') {
      scopeDeploy.value = true;
      scopeWrite.value = true;
      scopeAdmin.value = false;
    } else {
      scopeDeploy.value = false;
      scopeWrite.value = false;
      scopeAdmin.value = false;
    }
  }

  function selectedScopes(): PatScope[] {
    const scopes: PatScope[] = ['read'];
    if (scopeDeploy.value) scopes.push('deploy');
    if (scopeWrite.value) scopes.push('write');
    if (scopeAdmin.value) scopes.push('admin');
    return scopes;
  }

  // Claim-admin form state
  const claimToken = createState('');
  const claiming = createState(false);
  const claimMessage = createState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Cloudflare multi-account state. cfBusy gates all CF mutations (Add,
  // Edit-label, Remove) — single-flight keeps the model simple and matches
  // the rest of this page's pattern. cfFormError only surfaces add errors;
  // per-row mutations fall back to alert() on failure.
  const newCfLabel = createState('');
  const newCfApiToken = createState('');
  // Inline edit-account state. Only one account is editable at a time —
  // editingAccountId holds the in-flight account's id (or null); the row's
  // markup switches between view (label + IDs + Edit/Remove) and edit
  // (full form with label + apiToken + tunnelId + tunnelSecret inputs +
  // Save/Cancel) by reactive-comparing acct.id against editingAccountId.
  //
  // Seeding rules per field:
  //   - editingLabel, editingTunnelId: seeded with current values so the
  //     user can tweak instead of retyping.
  //   - editingApiToken, editingTunnelSecret: ALWAYS seeded empty (server
  //     never returns decrypted secrets; we couldn't pre-fill even if we
  //     wanted to). Empty on Save means "leave unchanged".
  const editingAccountId = createState<string | null>(null);
  const editingLabel = createState('');
  const editingApiToken = createState('');
  const editingTunnelId = createState('');
  const editingTunnelSecret = createState('');
  // Toggle: "create a new tunnel" (default) vs "adopt an existing tunnel".
  // When on, the form shows Tunnel ID + Tunnel Secret inputs and the submit
  // sends them along with the API token; the backend validates the tunnel
  // exists under the resolved CF account before adopting it.
  const useExistingTunnel = createState(false);
  const newCfTunnelId = createState('');
  const newCfTunnelSecret = createState('');
  const cfBusy = createState(false);
  const rotatingSecret = createState(false);
  const cfFormError = createState('');
  // Last successful rotation result, so we can show "Rotated secret for
  // {name} ({cnameTarget})" inline beneath the button. Cleared on the next
  // mutate (add account / rotate again / toggle adopt).
  const cfRotateResult = createState<{ tunnelName: string; cnameTarget: string } | null>(null);
  // Drives the Rotate button's disabled state. Reactive over three sources:
  // rotatingSecret (block re-clicks), API token + Tunnel ID (both required
  // server-side for CF to authorize + locate the tunnel). Re-computes
  // whenever any of them change, so the button enables/disables live as
  // the user types in either field above it.
  const rotateButtonDisabled = computed(
    [rotatingSecret, newCfApiToken, newCfTunnelId],
    (busy, token, tunnelId) =>
      busy || !token.trim() || !tunnelId.trim()
  );

  async function reloadPats() {
    pats.value = { kind: 'loading' };
    try {
      const tokens = await api.listPats();
      pats.value = { kind: 'ready', tokens, created: null };
    } catch (err) {
      pats.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function reloadInvites() {
    invites.value = { kind: 'loading' };
    try {
      const invitations = await api.listInvitations();
      invites.value = { kind: 'ready', invitations };
    } catch (err) {
      invites.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function reloadCloudflare() {
    cf.value = { kind: 'loading' };
    try {
      // Parallel fetch — the two endpoints are independent and there's no
      // reason to serialize them. If platform-default fetch fails (e.g. server
      // older than M7.6 and the route 404s), we still surface accounts.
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
    // When the adopt toggle is on, require BOTH fields. The server also
    // enforces this, but failing client-side avoids the round-trip and
    // keeps the form state in sync with what we're about to send.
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
        adoptTunnel
          ? {
              tunnelId: newCfTunnelId.value.trim(),
              tunnelSecret: newCfTunnelSecret.value.trim(),
            }
          : undefined
      );
      newCfApiToken.value = '';
      newCfLabel.value = '';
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
   * /cfd_tunnel/:id, then fills the new value into the Secret field so the
   * user can immediately proceed with Add.
   *
   * Destructive: the prior secret stops working within ~30s — any
   * cloudflared connector currently using this tunnel will disconnect and
   * must be re-provisioned. We confirm that explicitly before firing.
   *
   * Disabled (in the UI) until the user has filled both the API token and
   * the Tunnel ID — those are the two values CF needs to authorize + locate
   * the tunnel. Doesn't consume the Secret field.
   */
  async function onRotateTunnelSecret() {
    if (rotatingSecret.value) return;
    const apiToken = newCfApiToken.value.trim();
    const tunnelId = newCfTunnelId.value.trim();
    if (!apiToken || !tunnelId) {
      cfFormError.value =
        'Paste your API token and Tunnel ID first, then rotate.';
      return;
    }
    // Identify the tunnel by hostname (CNAME target = derived from ID) so
    // the user can verify they're about to rotate the right one. CF-side
    // tunnel name isn't available pre-confirm without an extra round-trip;
    // the derived hostname is the same identifier shown everywhere else
    // in the app (accountToSummary), so it's recognizable.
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
    // back to platform-default (or undefined) AND resets their custom domains
    // to pending — destructive, so confirm every time even when zero
    // projects are bound (the tunnel + Deployment are still torn down).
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
   * Sets editingAccountId so only this row swaps to edit mode.
   */
  function onStartEditAccount(acct: CloudflareAccountSummary) {
    if (cfBusy.value) return;
    editingAccountId.value = acct.id;
    editingLabel.value = acct.label || '';
    editingApiToken.value = '';
    editingTunnelId.value = acct.tunnelId;
    editingTunnelSecret.value = '';
  }

  function onCancelEditAccount() {
    if (cfBusy.value) return;
    editingAccountId.value = null;
    editingLabel.value = '';
    editingApiToken.value = '';
    editingTunnelId.value = '';
    editingTunnelSecret.value = '';
  }

  /**
   * Save account edits. Builds a patch containing ONLY the fields that
   * changed from the seeded values — the server treats absent fields as
   * "leave unchanged". For secret fields (apiToken, tunnelSecret), an
   * empty input is treated as unchanged (since we never seed them with
   * the real value). For non-secret fields, we compare to the original
   * to avoid sending no-op writes.
   *
   * Rejects (returns early, no API call) when:
   *   - label is empty after trim (server would silently no-op, but we
   *     catch client-side for snappier feedback)
   *   - nothing actually changed from the original
   */
  async function onSaveEditAccount(acct: CloudflareAccountSummary) {
    if (cfBusy.value) return;
    const trimmedLabel = editingLabel.value.trim();
    const trimmedTunnelId = editingTunnelId.value.trim();
    const trimmedApiToken = editingApiToken.value.trim();
    const trimmedTunnelSecret = editingTunnelSecret.value.trim();

    if (!trimmedLabel) return; // server would no-op; catch client-side

    const patch: {
      label?: string;
      apiToken?: string;
      tunnelId?: string;
      tunnelSecret?: string;
    } = {};
    if (trimmedLabel !== (acct.label || '')) patch.label = trimmedLabel;
    if (trimmedTunnelId !== acct.tunnelId) patch.tunnelId = trimmedTunnelId;
    // Secret fields: send only when user typed something. Empty = unchanged
    // (the seeding is always empty for these, so a non-empty value here is
    // always a real change).
    if (trimmedApiToken) patch.apiToken = trimmedApiToken;
    if (trimmedTunnelSecret) patch.tunnelSecret = trimmedTunnelSecret;

    if (
      patch.label === undefined &&
      patch.apiToken === undefined &&
      patch.tunnelId === undefined &&
      patch.tunnelSecret === undefined
    ) {
      // Nothing changed — bail out of edit mode without a round-trip.
      onCancelEditAccount();
      return;
    }

    cfBusy.value = true;
    try {
      await api.updateCloudflareAccount(acct.id, patch);
      editingAccountId.value = null;
      editingLabel.value = '';
      editingApiToken.value = '';
      editingTunnelId.value = '';
      editingTunnelSecret.value = '';
      await reloadCloudflare();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : String(err));
    } finally {
      cfBusy.value = false;
    }
  }

  async function onCreatePat(e: Event) {
    e.preventDefault();
    if (patCreating.value || !newPatName.value.trim()) return;
    patCreating.value = true;
    patFormError.value = '';
    try {
      const created = await api.createPat({
        name: newPatName.value.trim(),
        scopes: selectedScopes(),
      });
      newPatName.value = '';
      // Reset scope checkboxes to the safe default after creation so the next
      // token doesn't accidentally inherit the previous selection.
      scopeDeploy.value = false;
      scopeWrite.value = false;
      scopeAdmin.value = false;
      // Refresh list so the new token shows with its prefix, but also surface
      // the raw token in `created` for the one-time disclosure banner.
      const tokens = await api.listPats();
      pats.value = { kind: 'ready', tokens, created };
    } catch (err) {
      patFormError.value = err instanceof ApiError ? err.message : String(err);
    } finally {
      patCreating.value = false;
    }
  }

  async function onRevokePat(id: string) {
    if (!confirm('Revoke this token? CLI commands using it will stop working immediately.')) return;
    try {
      await api.revokePat(id);
      await reloadPats();
    } catch (err) {
      patFormError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  async function onAcceptInvite(id: string) {
    try {
      await api.acceptInvitation(id);
      await reloadInvites();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : String(err));
    }
  }

  async function onDeclineInvite(id: string) {
    try {
      await api.declineInvitation(id);
      await reloadInvites();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : String(err));
    }
  }

  async function onClaimAdmin(e: Event) {
    e.preventDefault();
    if (claiming.value || !claimToken.value.trim()) return;
    claiming.value = true;
    claimMessage.value = null;
    try {
      const result = await api.claimAdmin(claimToken.value.trim());
      // Server issues a fresh JWT embedding the new isAdmin=true state.
      // Store it and refresh the cached user record so the header re-renders.
      setToken(result.token);
      setCurrentUser(result.user);
      claimToken.value = '';
      claimMessage.value = {
        kind: 'ok',
        text: `Promoted to admin${result.reassignedProjects > 0 ? `; ${result.reassignedProjects} legacy project(s) reassigned to you` : ''}.`,
      };
    } catch (err) {
      claimMessage.value = {
        kind: 'error',
        text: err instanceof ApiError ? err.message : String(err),
      };
    } finally {
      claiming.value = false;
    }
  }

  reloadPats();
  reloadInvites();
  reloadCloudflare();

  return div(
    { className: 'container' },
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'Settings')
    ),
    // ─── Cloudflare accounts (multi-account, M7.6) ────────────────────────
    // Each connected CF account gets its own cloudflared Deployment and tunnel.
    // Projects can bind to any one of them (or fall back to the platform
    // default). The add + remove + set-default mutations require a `write`
    // PAT scope server-side — plain-JWT-only users see the panel but can't
    // mutate. Removing an account cascades: bound projects flip to the
    // platform default and their domains reset to pending.
    div(
      { className: 'panel' },
      h2({ className: 'panel__title' }, 'Cloudflare accounts'),
      p(
        { className: 'muted' },
        'Connect one or more Cloudflare accounts so custom domains on your projects can route through dedicated tunnels. Tokens are stored encrypted and only used to manage their respective tunnels.'
      ),
      reactive(cf, (s) => {
        if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
        if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
        return div(
          // Platform-default info row — only shown when the operator has
          // configured the fallback CF account via .env. Lets users know
          // their projects will keep working even if they have no account.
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
          // Accounts list. Empty list is fine — projects fall back to the
          // platform default when configured; otherwise the project page
          // surfaces a "connect an account first" CTA.
          s.accounts.length === 0
            ? p(
                { className: 'muted' },
                s.platformDefault
                  ? 'No personal accounts added. Add one if you want custom domains on zones the platform default can’t reach.'
                  : 'No accounts added yet. Add one below to enable custom domains on your projects.'
              )
            : ul(
                { className: 'cf-account-list' },
                ...s.accounts.map((acct) =>
                  li(
                    { className: 'cf-account-row', key: acct.id },
                    div(
                      { className: 'cf-account-row__meta' },
                      // View/edit toggle is driven by editingAccountId: when
                      // it matches this row's id we render the full edit
                      // form (label + apiToken + tunnelId + tunnelSecret
                      // inputs); otherwise we render the static strong(label).
                      // The IDs row stays visible in both modes so the user
                      // keeps context (which CF account + tunnel they're
                      // editing).
                      reactive(editingAccountId, (editingId) =>
                        editingId === acct.id
                          ? div(
                              { className: 'cf-account-edit' },
                              // Label — editable text, seeded with current.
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
                              // API Token — password, never seeded (server
                              // doesn't return decrypted). Empty = unchanged.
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
                              // Tunnel ID — editable text, seeded with current.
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
                              // Tunnel Secret — password, never seeded.
                              // 64 hex chars (CF's format); server validates.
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
                          : div(
                              strong(acct.label || 'Untitled account')
                            )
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
                        )
                      )
                    ),
                    div(
                      { className: 'cf-account-row__actions' },
                      reactive(editingAccountId, (editingId) =>
                        editingId === acct.id
                          ? // Edit mode: Save + Cancel. Save passes the full
                            // acct object so the handler can diff each field
                            // against its original value and send only what
                            // actually changed.
                            div(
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
                          : // View mode: Edit + Remove. Edit seeds the form
                            // with the account's current non-secret values
                            // so the user can tweak without retyping.
                            div(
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
          // Add-account form. Always rendered at the bottom so users can
          // add a second (third, ...) account without losing the existing
          // list. Scope help text mirrors the permissions the backend
          // actually exercises (token verify, tunnel create/delete/ingress
          // patch, zone read for accountId fallback).
          form(
            { onsubmit: onAddCloudflareAccount, className: 'cf-form' },
            p(
              { className: 'muted' },
              'Token needs these permissions: ',
              strong('Account → Cloudflare Tunnel → Edit'),
              ', ',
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
              type: 'password',
              placeholder: 'Cloudflare API token',
              autocomplete: 'off',
              ...bindValue(newCfApiToken),
              onchange: () => {
                // Editing the token invalidates any prior rotate result —
                // they may now be looking at a different CF account entirely.
                cfRotateResult.value = null;
              },
            }),
            // Toggle: "use an existing tunnel" vs "let platform create one".
            // Off by default — most users want a fresh tunnel. Adopt path
            // is for users who already operate a tunnel for other services
            // and want this platform to share it instead of running a
            // duplicate connector.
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
                        // Different Tunnel ID → prior rotate result no longer applies.
                        cfRotateResult.value = null;
                      },
                    }),
                    input({
                      type: 'password',
                      placeholder: 'Tunnel Secret (64 hex chars)',
                      autocomplete: 'off',
                      ...bindValue(newCfTunnelSecret),
                    }),
                    // "I lost my secret" escape hatch. Disabled until the
                    // user has filled both the API token (lives in the
                    // outer form) and the Tunnel ID. Destructive — handler
                    // window.confirm()s before hitting the API.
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
                    // Success acknowledgement. Shows the CF-side tunnel name
                    // + derived hostname so the user can verify the rotate
                    // hit the right tunnel. Cleared on next mutate.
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
        );
      })
    ),
    // ─── Pending invitations ────────────────────────────────────────────────
    div(
      { className: 'panel' },
      h2({ className: 'panel__title' }, 'Pending invitations'),
      reactive(invites, (s) => {
        if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
        if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
        if (s.invitations.length === 0) {
          return p({ className: 'muted' }, 'No pending invitations.');
        }
        return ul(
          { className: 'invite-list' },
          ...s.invitations.map((inv) =>
            li(
              { className: 'invite-item' },
              div(
                strong(`${inv.projectName}`),
                span({ className: 'muted' }, ` · invited by ${inv.inviterUsername} as ${inv.role}`)
              ),
              div(
                { className: 'invite-item__actions' },
                button(
                  {
                    className: 'btn btn--primary btn--sm',
                    onclick: () => onAcceptInvite(inv.id),
                  },
                  'Accept'
                ),
                button(
                  {
                    className: 'btn btn--sm',
                    onclick: () => onDeclineInvite(inv.id),
                  },
                  'Decline'
                )
              )
            )
          )
        );
      })
    ),
    // ─── Personal Access Tokens ──────────────────────────────────────────────
    div(
      { className: 'panel' },
      h2({ className: 'panel__title' }, 'Personal Access Tokens'),
      p(
        { className: 'muted' },
        'Used by the CLI (`web-deploy login --token ...`). Tokens are shown once at creation — copy immediately.'
      ),
      reactive(pats, (s) => {
        if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
        if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
        const createdBanner = s.created
          ? div(
              { className: 'pat-created' },
              p(strong(`Created "${s.created.token.name}" — copy this token now:`)),
              code({ className: 'pat-created__value' }, s.created.tokenValue),
              button(
                {
                  className: 'btn btn--sm',
                  onclick: () => {
                    navigator.clipboard?.writeText(s.created!.tokenValue).catch(() => {});
                  },
                },
                'Copy'
              )
            )
          : div();
        const list = s.tokens.length === 0
          ? p({ className: 'muted' }, 'No tokens yet.')
          : ul(
              { className: 'pat-list' },
              ...s.tokens.map((t) =>
                li(
                  { className: 'pat-item' },
                  div(
                    { className: 'pat-item__meta' },
                    strong(t.name),
                    span({ className: 'muted' }, ` · ${t.prefix}…`),
                    t.lastUsedAt
                      ? span({ className: 'muted' }, ` · last used ${fmtDate(t.lastUsedAt)}`)
                      : span({ className: 'muted' }, ' · never used'),
                    t.expiresAt
                      ? span({ className: 'muted' }, ` · expires ${fmtDate(t.expiresAt)}`)
                      : span()
                  ),
                    div(
                      { className: 'pat-item__scopes' },
                      ...renderScopeBadges(t.scopes)
                    ),
                  button(
                    {
                      className: 'btn btn--sm',
                      onclick: () => onRevokePat(t.id),
                    },
                    'Revoke'
                  )
                )
              )
            );
        return div(createdBanner, list);
      }),
      form(
        { onsubmit: onCreatePat, className: 'pat-form' },
        input({
          type: 'text',
          placeholder: 'Token name (e.g. laptop-cli)',
          ...bindValue(newPatName),
        }),
        div(
          { className: 'pat-scopes' },
          p({ className: 'pat-scopes__label' }, 'Scopes (read is always granted)'),
          div(
            { className: 'pat-presets' },
            button(
              {
                type: 'button',
                className: 'btn btn--sm',
                onclick: () => applyPreset('ci'),
              },
              'CI bot'
            ),
            button(
              {
                type: 'button',
                className: 'btn btn--sm',
                onclick: () => applyPreset('automation'),
              },
              'Project automation'
            ),
            button(
              {
                type: 'button',
                className: 'btn btn--sm',
                onclick: () => applyPreset('readonly'),
              },
              'Read-only'
            )
          ),
          div(
            { className: 'pat-scopes__checks' },
            // `read` is shown as a permanent badge — every PAT has it.
            span({ className: 'pat-scope-badge pat-scope-badge--read' }, 'read'),
            label(
              { className: 'pat-scope-check' },
              input({
                type: 'checkbox',
                ...bindChecked(scopeDeploy),
              }),
              ' deploy — trigger / cancel / rollback deployments'
            ),
            label(
              { className: 'pat-scope-check' },
              input({
                type: 'checkbox',
                ...bindChecked(scopeWrite),
              }),
              ' write — change project config, env vars, members, domains'
            ),
            label(
              { className: 'pat-scope-check' },
              input({
                type: 'checkbox',
                ...bindChecked(scopeAdmin),
              }),
              ' admin — user management (admin role still required)'
            )
          )
        ),
        reactive(patFormError, (e) => (e ? p({ className: 'form__error' }, e) : div())),
        reactive(patCreating, (c) =>
          button(
            { type: 'submit', disabled: c, className: 'btn btn--primary' },
            c ? 'Creating…' : 'Generate token'
          )
        )
      )
    ),
    // ─── Claim admin (visible to everyone; useful only for non-admins) ────────
    reactive(authState.user, (u) =>
      div(
        { className: 'panel' },
        h2({ className: 'panel__title' }, 'Claim admin'),
        u?.isAdmin
          ? p(
              { className: 'muted' },
              'You are already an instance admin. Share the claim token from the server startup log with the first user only.'
            )
          : p(
              { className: 'muted' },
              'If this is a fresh install, paste the admin claim token from the server startup log to become the first admin and inherit any pre-existing projects.'
            ),
        form(
          { onsubmit: onClaimAdmin, className: 'claim-form' },
          input({
            type: 'text',
            placeholder: 'Claim token',
            autocomplete: 'off',
            ...bindValue(claimToken),
          }),
          reactive(claimMessage, (m) =>
            m
              ? p({ className: m.kind === 'ok' ? 'form__success' : 'form__error' }, m.text)
              : div()
          ),
          reactive(claiming, (c) =>
            button(
              { type: 'submit', disabled: c, className: 'btn btn--primary' },
              c ? 'Claiming…' : 'Claim admin'
            )
          )
        )
      )
    )
  );
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // Compact absolute date — relative is misleading for tokens that can sit for months.
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Truncate a UUID-shaped id for display — CF account + tunnel ids are 32+ hex
 * chars and would dominate the row if rendered whole. The full id is always
 * available in the underlying record (and on the audit log); the shorten is
 * purely cosmetic.
 */
function shortenId(id: string): string {
  if (id.length <= 12) return id;
  return `${id.slice(0, 8)}…`;
}

/**
 * Render one colored badge per scope on a token. The order is fixed
 * (read, deploy, write, admin) regardless of how the token stored them so
 * the list reads consistently. A token with all four scopes is the backfilled
 * "legacy" shape — we still render the four badges; the audit log + CLI show
 * the "all (legacy)" label separately when no scopes were stored.
 */
function renderScopeBadges(scopes: PatScope[]): ReturnType<typeof span>[] {
  const order: PatScope[] = ['read', 'deploy', 'write', 'admin'];
  return order
    .filter((s) => scopes.includes(s))
    .map((s) =>
      span({ className: `pat-scope-badge pat-scope-badge--${s}` }, s)
    );
}
