import {
  div,
  h1,
  h2,
  p,
  button,
  input,
  form,
  ul,
  li,
  span,
  strong,
  code,
  label,
} from 'elit/el';
import { createState, reactive, bindValue, bindChecked } from 'elit/state';
import type {
  Invitation,
  PatScope,
  PersonalAccessToken,
  PatCreateResponse,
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

export function SettingsPage() {
  const pats = createState<PatState>({ kind: 'loading' });
  const invites = createState<InviteState>({ kind: 'loading' });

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

  return div(
    { className: 'container' },
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'Settings')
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
