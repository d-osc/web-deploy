import { div, p, button, ul, li, span, strong, code, label, form, input, svgSvg, svgCircle, svgPath } from '@elitjs/el';
import { createState, reactive, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type {
  PatScope,
  PersonalAccessToken,
} from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';
import { PageHeader, Section, SectionEmpty } from '../../components/ProjectSection.ts';

// One-time raw-token disclosure — surfaced via the created-banner after
// either create OR regenerate. The `kind` discriminates banner copy:
//   - 'create'     → "Created ... — copy this token now:"
//   - 'regenerate' → "Rotated raw token for ... — copy this token now:"
// Both branches share the same Copy + Dismiss + Delete actions.
interface PatBanner {
  kind: 'create' | 'regenerate';
  token: PersonalAccessToken;
  tokenValue: string;
}

type PatState =
  | { kind: 'loading' }
  | { kind: 'ready'; tokens: PersonalAccessToken[]; created: PatBanner | null }
  | { kind: 'error'; message: string };

/**
 * Personal Access Tokens tab. Used by the CLI (`web-deploy login --token ...`).
 * Tokens are SHA-256 hashed server-side — raw value is shown ONCE at create
 * or regenerate time via the created-banner; after Dismiss it can't be
 * recovered (no copy from list). Supports rename + scope edit (PATCH) and
 * regenerate (POST /regenerate, which invalidates the previous raw token
 * immediately and surfaces a new one).
 */
export function SettingsTokensPage(): VNode {
  const pats = createState<PatState>({ kind: 'loading' });

  // New-PAT form state
  const newPatName = createState('');
  const patCreating = createState(false);
  const patFormError = createState('');
  // Created-token banner copy feedback. Flips to true for ~2s after a
  // successful clipboard write so the Copy button re-renders as "Copied!"
  // with a green tint.
  const patCopied = createState(false);
  // Inline edit-PAT state. Only one PAT editable at a time.
  const editingPatId = createState<string | null>(null);
  const editPatName = createState('');
  const editPatDeploy = createState(false);
  const editPatWrite = createState(false);
  const editPatAdmin = createState(false);
  // Scope checkboxes for the create form. `read` is always granted
  // server-side and isn't a toggle — it's understood. The three below are
  // independent; no scope implies another. Presets set them all at once.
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

  async function reloadPats() {
    pats.value = { kind: 'loading' };
    try {
      const tokens = await api.listPats();
      pats.value = { kind: 'ready', tokens, created: null };
    } catch (err) {
      pats.value = { kind: 'error', message: (err as Error).message };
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
      // Reset scope checkboxes to the safe default after creation so the
      // next token doesn't accidentally inherit the previous selection.
      scopeDeploy.value = false;
      scopeWrite.value = false;
      scopeAdmin.value = false;
      // Refresh list so the new token shows with its prefix, but also
      // surface the raw token in `created` for the one-time disclosure
      // banner.
      const tokens = await api.listPats();
      pats.value = {
        kind: 'ready',
        tokens,
        created: { kind: 'create', token: created.token, tokenValue: created.tokenValue },
      };
    } catch (err) {
      patFormError.value = err instanceof ApiError ? err.message : String(err);
    } finally {
      patCreating.value = false;
    }
  }

  async function onRevokePat(id: string) {
    if (!confirm('Delete this token? CLI commands using it will stop working immediately.')) return;
    try {
      await api.revokePat(id);
      await reloadPats();
      // If the deleted PAT was mid-edit, bail out of edit mode so its
      // now-ghost inputs don't try to PATCH a 404'd resource on Save.
      if (editingPatId.value === id) editingPatId.value = null;
    } catch (err) {
      patFormError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  // ─── Inline PAT edit (name + scopes) ────────────────────────────────────
  function onStartEditPat(t: PersonalAccessToken) {
    editingPatId.value = t.id;
    editPatName.value = t.name;
    editPatDeploy.value = t.scopes.includes('deploy');
    editPatWrite.value = t.scopes.includes('write');
    editPatAdmin.value = t.scopes.includes('admin');
    patFormError.value = '';
  }

  function onCancelEditPat() {
    editingPatId.value = null;
  }

  // Build the PATCH body by diffing each field against its seeded value.
  // Empty patch is rejected by the server with 400; we guard client-side
  // too so the user gets a faster, less noisy signal.
  async function onSaveEditPat(t: PersonalAccessToken) {
    const trimmedName = editPatName.value.trim();
    const nextScopes: PatScope[] = ['read'];
    if (editPatDeploy.value) nextScopes.push('deploy');
    if (editPatWrite.value) nextScopes.push('write');
    if (editPatAdmin.value) nextScopes.push('admin');

    const patch: { name?: string; scopes?: PatScope[] } = {};
    if (trimmedName && trimmedName !== t.name) patch.name = trimmedName;
    // Array comparison by join — order is normalized server-side.
    if (nextScopes.join(',') !== t.scopes.slice().sort().join(',')) {
      patch.scopes = nextScopes;
    }
    if (patch.name === undefined && patch.scopes === undefined) {
      editingPatId.value = null;
      return;
    }
    try {
      await api.updatePat(t.id, patch);
      editingPatId.value = null;
      await reloadPats();
    } catch (err) {
      patFormError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  // Regenerate the raw token. The previous raw value stops working
  // immediately; we surface the new value via the same created-banner UI
  // (with kind: 'regenerate' so the banner copy reads "Rotated").
  async function onRegeneratePat(t: PersonalAccessToken) {
    if (
      !confirm(
        `Regenerate raw token for "${t.name}"? The previous token stops working immediately — any CLI or CI using it will fail until updated with the new value.`
      )
    )
      return;
    try {
      const result = await api.regeneratePat(t.id);
      const tokens = await api.listPats();
      pats.value = {
        kind: 'ready',
        tokens,
        created: { kind: 'regenerate', token: result.token, tokenValue: result.tokenValue },
      };
      patCopied.value = false;
    } catch (err) {
      patFormError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  // Copy the raw token from the one-time created banner.
  async function onCopyPatToken() {
    const s = pats.value;
    if (s.kind !== 'ready' || !s.created) return;
    try {
      await navigator.clipboard?.writeText(s.created.tokenValue);
      patCopied.value = true;
      setTimeout(() => {
        patCopied.value = false;
      }, 2000);
    } catch {
      // Swallow — clipboard API rejection. The user can still manually
      // select the visible token text as a fallback.
    }
  }

  // Dismiss the created-banner. Setting `created` to null hides the banner
  // but keeps the token in `tokens` (already refreshed on creation).
  function onDismissCreatedPat() {
    const s = pats.value;
    if (s.kind !== 'ready') return;
    pats.value = { ...s, created: null };
    patCopied.value = false;
  }

  // Actually delete the just-created token (e.g. created by mistake).
  async function onDeleteCreatedPat() {
    const s = pats.value;
    if (s.kind !== 'ready' || !s.created) return;
    if (!confirm('Delete this token? CLI commands using it will stop working immediately.')) return;
    try {
      await api.revokePat(s.created.token.id);
      const tokens = await api.listPats();
      pats.value = { kind: 'ready', tokens, created: null };
      patCopied.value = false;
    } catch (err) {
      patFormError.value = err instanceof ApiError ? err.message : String(err);
    }
  }

  reloadPats();

  return div(
    PageHeader({
      icon: KeyIcon(18),
      title: 'Access Tokens',
      subtitle: 'Personal tokens for the CLI and automation. Raw value is shown once at create or regenerate time.',
    }),
    Section(
      {
        title: 'Tokens',
        subtitle: 'Used by the CLI (`web-deploy login --token ...`). Tokens are SHA-256 hashed server-side.',
      },
      reactive(pats, (s) => {
        if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
        if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
        const createdBanner = s.created
          ? div(
              { className: 'pat-created' },
              p(
                strong(
                  s.created.kind === 'create'
                    ? `Created "${s.created.token.name}" — copy this token now:`
                    : `Rotated raw token for "${s.created.token.name}" — copy this token now:`
                )
              ),
              code({ className: 'pat-created__value' }, s.created.tokenValue),
              div(
                { className: 'pat-created__actions' },
                reactive(patCopied, (copied) =>
                  button(
                    {
                      className: 'btn btn--sm ' + (copied ? 'btn--success' : 'btn--primary'),
                      onclick: () => onCopyPatToken(),
                    },
                    copied ? 'Copied!' : 'Copy'
                  )
                ),
                button(
                  {
                    className: 'btn btn--sm',
                    onclick: () => onDismissCreatedPat(),
                  },
                  'Dismiss'
                ),
                button(
                  {
                    className: 'btn btn--sm btn--danger',
                    onclick: () => onDeleteCreatedPat(),
                  },
                  'Delete'
                )
              )
            )
          : div();
        const list = s.tokens.length === 0
          ? SectionEmpty({ text: 'No tokens yet — create one below.' })
          : ul(
              { className: 'pat-list' },
              ...s.tokens.map((t) =>
                li(
                  { className: 'pat-item', key: t.id },
                  // editingPatId drives the view↔edit swap.
                  reactive(editingPatId, (editId) =>
                    editId === t.id
                      ? div(
                          { className: 'pat-item__edit' },
                          div(
                            { className: 'form__field' },
                            label('Name'),
                            input({
                              type: 'text',
                              autocomplete: 'off',
                              ...bindValue(editPatName),
                            })
                          ),
                          div(
                            { className: 'pat-scopes' },
                            p(
                              { className: 'pat-scopes__label' },
                              'Scopes (read is always granted)'
                            ),
                            span({ className: 'pat-scope-badge pat-scope-badge--read' }, 'read'),
                            // Each scope checkbox is wrapped in reactive()
                            // because Elit's bindChecked is one-way on the
                            // DOM target — without the wrapper, the seed
                            // from onStartEditPat (when the user opens
                            // Edit on a different PAT) wouldn't visually
                            // reach the checkbox.
                            reactive(editPatDeploy, (d) =>
                              label(
                                { className: 'pat-scope-check' },
                                input({
                                  type: 'checkbox',
                                  checked: d,
                                  onInput: (e: Event) => {
                                    editPatDeploy.value = (e.target as HTMLInputElement).checked;
                                  },
                                }),
                                ' deploy'
                              )
                            ),
                            reactive(editPatWrite, (w) =>
                              label(
                                { className: 'pat-scope-check' },
                                input({
                                  type: 'checkbox',
                                  checked: w,
                                  onInput: (e: Event) => {
                                    editPatWrite.value = (e.target as HTMLInputElement).checked;
                                  },
                                }),
                                ' write'
                              )
                            ),
                            reactive(editPatAdmin, (a) =>
                              label(
                                { className: 'pat-scope-check' },
                                input({
                                  type: 'checkbox',
                                  checked: a,
                                  onInput: (e: Event) => {
                                    editPatAdmin.value = (e.target as HTMLInputElement).checked;
                                  },
                                }),
                                ' admin'
                              )
                            )
                          ),
                          div(
                            { className: 'pat-item__edit-actions' },
                            button(
                              {
                                className: 'btn btn--sm btn--primary',
                                onclick: () => onSaveEditPat(t),
                              },
                              'Save'
                            ),
                            button(
                              {
                                className: 'btn btn--sm',
                                onclick: () => onCancelEditPat(),
                              },
                              'Cancel'
                            )
                          )
                        )
                      : div(
                          { className: 'pat-item__view' },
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
                          div(
                            { className: 'pat-item__actions' },
                            button(
                              {
                                className: 'btn btn--sm',
                                onclick: () => onStartEditPat(t),
                              },
                              'Edit'
                            ),
                            button(
                              {
                                className: 'btn btn--sm',
                                onclick: () => onRegeneratePat(t),
                              },
                              'Regenerate'
                            ),
                            button(
                              {
                                className: 'btn btn--sm btn--danger',
                                onclick: () => onRevokePat(t.id),
                              },
                              'Delete'
                            )
                          )
                        )
                  )
                )
              )
            );
        return div(createdBanner, list);
      }),
    ),
    Section(
      {
        title: 'Create token',
        subtitle: 'Pick a preset or choose custom scopes. `read` is always granted.',
      },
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
            // Each scope checkbox wrapped in reactive() so applyPreset()
            // changes (programmatic state writes) re-render the checkbox
            // visually. Elit's bindChecked is one-way on DOM: it captures
            // the initial value but doesn't subscribe to state changes.
            // Without this wrapper, clicking a preset button silently
            // updates the state and the checkbox stays where it was.
            reactive(scopeDeploy, (d) =>
              label(
                { className: 'pat-scope-check' },
                input({
                  type: 'checkbox',
                  checked: d,
                  onInput: (e: Event) => {
                    scopeDeploy.value = (e.target as HTMLInputElement).checked;
                  },
                }),
                ' deploy — trigger / cancel / rollback deployments'
              )
            ),
            reactive(scopeWrite, (w) =>
              label(
                { className: 'pat-scope-check' },
                input({
                  type: 'checkbox',
                  checked: w,
                  onInput: (e: Event) => {
                    scopeWrite.value = (e.target as HTMLInputElement).checked;
                  },
                }),
                ' write — change project config, env vars, members, domains'
              )
            ),
            reactive(scopeAdmin, (a) =>
              label(
                { className: 'pat-scope-check' },
                input({
                  type: 'checkbox',
                  checked: a,
                  onInput: (e: Event) => {
                    scopeAdmin.value = (e.target as HTMLInputElement).checked;
                  },
                }),
                ' admin — user management (admin role still required)'
              )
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
 * the list reads consistently. A token with all four scopes is the
 * backfilled "legacy" shape — we still render the four badges; the audit
 * log + CLI show the "all (legacy)" label separately when no scopes were
 * stored.
 */
function renderScopeBadges(scopes: PatScope[]): ReturnType<typeof span>[] {
  const order: PatScope[] = ['read', 'deploy', 'write', 'admin'];
  return order
    .filter((s) => scopes.includes(s))
    .map((s) =>
      span({ className: `pat-scope-badge pat-scope-badge--${s}` }, s)
    );
}

// ─── Inline icons ────────────────────────────────────────────────────────

function KeyIcon(size: number): VNode {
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
    svgPath({ d: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3' }),
  );
}
