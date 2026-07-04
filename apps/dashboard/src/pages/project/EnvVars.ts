import { div, h2, p, button, input } from 'elit/el';
import { reactive, createState } from 'elit/state';
import type { VNode } from 'elit';
import type { EnvVarListItem, EnvVarScope } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

type EnvState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready' };

interface EnvDraftRow {
  id?: string;
  key: string;
  value: string;
  reveal: boolean;
  scope: EnvVarScope;
}

const KEY_PATTERN = /^[A-Z_][A-Z0-9_]*$/;

/**
 * Environment Variables tab — runtime vs build scope editor. Build vars
 * (NPM_TOKEN etc.) reach the build only; runtime vars go into the pod.
 *
 * Draft state mirrors server list initially; rows added with "Add variable"
 * have no id. Save PUTs the whole map server-side (idempotent full replace),
 * then re-syncs the draft from the response so ids are reassigned.
 *
 * Lifted from ProjectDetail.ts lines 540–640 (env-vars section),
 * 74–82 (syncDraftFromServer), and 216–289 (env handlers + onSaveEnv).
 */
export function EnvVarsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<EnvState>({ kind: 'loading' });
  const draft = createState<EnvDraftRow[]>([]);
  const saving = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  function syncFromServer(vars: EnvVarListItem[]): void {
    draft.value = vars.map((v) => ({
      id: v.id,
      key: v.key,
      value: v.value,
      reveal: false,
      scope: v.scope,
    }));
  }

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const vars = await api.listEnvVars(projectId);
      syncFromServer(vars);
      state.value = { kind: 'ready' };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  function addRow(): void {
    draft.value = [
      ...draft.value,
      { key: '', value: '', reveal: true, scope: 'runtime' as EnvVarScope },
    ];
  }

  function removeRow(index: number): void {
    draft.value = draft.value.filter((_, i) => i !== index);
  }

  function toggleReveal(index: number): void {
    draft.value = draft.value.map((row, i) =>
      i === index ? { ...row, reveal: !row.reveal } : row
    );
  }

  function updateKey(index: number, key: string): void {
    draft.value = draft.value.map((row, i) => (i === index ? { ...row, key } : row));
  }

  function updateValue(index: number, value: string): void {
    draft.value = draft.value.map((row, i) => (i === index ? { ...row, value } : row));
  }

  function updateScope(index: number, scope: EnvVarScope): void {
    draft.value = draft.value.map((row, i) => (i === index ? { ...row, scope } : row));
  }

  async function onSave() {
    if (saving.value) return;
    const rows = draft.value;
    const map: Record<string, { value: string; scope: EnvVarScope }> = {};
    for (const row of rows) {
      const key = row.key.trim();
      if (!key) continue;
      if (!KEY_PATTERN.test(key)) {
        message.value = {
          kind: 'error',
          text: `Invalid key "${key}" — use uppercase letters, digits, and underscores, must start with a letter or underscore.`,
        };
        return;
      }
      if (key in map) {
        message.value = { kind: 'error', text: `Duplicate key "${key}".` };
        return;
      }
      map[key] = { value: row.value, scope: row.scope };
    }
    saving.value = true;
    message.value = null;
    try {
      const updated = await api.setEnvVars(projectId, map);
      syncFromServer(updated);
      message.value = {
        kind: 'success',
        text: 'Saved. New deployments will pick up these variables.',
      };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      saving.value = false;
    }
  }

  reload();

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      return div(
        div(
          { className: 'page__header page__header--compact' },
          h2({ className: 'detail__heading' }, 'Environment Variables'),
          button({ className: 'btn', onclick: addRow }, 'Add variable')
        ),
        p(
          { className: 'muted' },
          'Runtime vars go into the running pod. Build vars (NPM_TOKEN, etc.) reach the build only and never leak to the pod. Save before deploying.'
        ),
        reactive(draft, (rows) => {
          if (rows.length === 0) {
            return p({ className: 'muted' }, 'No variables yet. Click Add variable to start.');
          }
          return div(
            { className: 'envvars' },
            ...rows.map((row, i) =>
              div(
                { className: `envvar__row${row.scope === 'build' ? ' envvar__row--build' : ''}` },
                input({
                  className: 'envvar__input envvar__key',
                  type: 'text',
                  value: row.key,
                  placeholder: 'KEY_NAME',
                  oninput: (e: Event) => updateKey(i, (e.target as HTMLInputElement).value),
                }),
                input({
                  className: 'envvar__input envvar__value',
                  type: row.reveal ? 'text' : 'password',
                  value: row.value,
                  placeholder: 'value',
                  oninput: (e: Event) => updateValue(i, (e.target as HTMLInputElement).value),
                }),
                div(
                  { className: 'envvar__scope-toggle' },
                  button(
                    {
                      className: `btn envvar__scope${row.scope === 'runtime' ? ' envvar__scope--active' : ''}`,
                      onclick: () => updateScope(i, 'runtime'),
                      title: 'Available in the running pod only',
                    },
                    'Runtime'
                  ),
                  button(
                    {
                      className: `btn envvar__scope${row.scope === 'build' ? ' envvar__scope--active' : ''}`,
                      onclick: () => updateScope(i, 'build'),
                      title: 'Available during build only — never reaches the pod',
                    },
                    'Build'
                  )
                ),
                button(
                  { className: 'btn', onclick: () => toggleReveal(i) },
                  row.reveal ? 'Hide' : 'Reveal'
                ),
                button(
                  { className: 'btn envvar__remove', onclick: () => removeRow(i) },
                  'Remove'
                )
              )
            )
          );
        }),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text
              )
            : div()
        ),
        div(
          { className: 'envvar__actions' },
          reactive(saving, (s) =>
            button(
              {
                className: 'btn btn--primary',
                onclick: onSave,
                disabled: s,
              },
              s ? 'Saving…' : 'Save variables'
            )
          )
        )
      );
    })
  );
}
