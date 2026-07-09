import { div, h2, p, button, input } from '@elitjs/el';
import { reactive, createState, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { EnvVarListItem, EnvVarScope } from '@web-deploy/shared-types';

/**
 * Internal State<T> type — elit/state doesn't export `State` directly, so we
 * derive it from createState via ReturnType. This gives us the same type
 * without depending on internals.
 */
type State<T> = ReturnType<typeof createState<T>>;
import { api } from '../../api/client.ts';

type EnvState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready' };

/**
 * One row's editable state, split into independent state cells per field.
 * Why per-field state (vs a single EnvDraftRow object): each `<input>` uses
 * `bindValue(field)` which updates the DOM value directly WITHOUT triggering
 * a parent re-render. If we used one state per row + reactive() wrapper,
 * every keystroke would recreate the entire row's DOM and steal focus.
 *
 * Container state below holds an array of these bundles; only `addRow` /
 * `removeRow` / `syncFromServer` mutate the array, so typing never causes
 * `rows.value` to change and the parent reactive() never fires.
 */
interface EnvDraftRow {
  id?: string;
  key: State<string>;
  value: State<string>;
  reveal: State<boolean>;
  scope: State<EnvVarScope>;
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
  const rows = createState<EnvDraftRow[]>([]);
  const saving = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  function syncFromServer(vars: EnvVarListItem[]): void {
    rows.value = vars.map((v) => ({
      id: v.id,
      key: createState(v.key),
      value: createState(v.value),
      reveal: createState(false),
      scope: createState<EnvVarScope>(v.scope),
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
    rows.value = [
      ...rows.value,
      {
        key: createState(''),
        value: createState(''),
        reveal: createState(true),
        scope: createState<EnvVarScope>('runtime'),
      },
    ];
  }

  function removeRow(index: number): void {
    rows.value = rows.value.filter((_, i) => i !== index);
  }

  async function onSave() {
    if (saving.value) return;
    const currentRows = rows.value;
    const map: Record<string, { value: string; scope: EnvVarScope }> = {};
    for (const row of currentRows) {
      const key = row.key.value.trim();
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
      map[key] = { value: row.value.value, scope: row.scope.value };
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
        reactive(rows, (rowList) => {
          if (rowList.length === 0) {
            return p({ className: 'muted' }, 'No variables yet. Click Add variable to start.');
          }
          return div(
            { className: 'envvars' },
            ...rowList.map((row, i) => renderRow(row, i, () => removeRow(i)))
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
          reactive(saving, (sv) =>
            button(
              {
                className: 'btn btn--primary',
                onclick: onSave,
                disabled: sv,
              },
              sv ? 'Saving…' : 'Save variables'
            )
          )
        )
      );
    })
  );
}

/**
 * Render a single env-var row. Each visual element that depends on a row's
 * state is wrapped in its own reactive() so typing in a key/value input
 * (managed by bindValue, no parent re-render) doesn't recreate sibling DOM.
 *
 * Layout:
 *   [KEY input]  [VALUE input (text/password based on reveal)]
 *   [Runtime | Build scope toggle]  [Reveal button]  [Remove]
 *
 * The container div's className includes `--build` modifier when scope=build,
 * so the whole row needs to re-render on scope change. That's fine — scope
 * change is a button click, not text input, so focus loss is irrelevant.
 */
function renderRow(row: EnvDraftRow, index: number, onRemove: () => void): VNode {
  return reactive(row.scope, (scope) =>
    div(
      { className: `envvar__row${scope === 'build' ? ' envvar__row--build' : ''}` },
      input({
        className: 'envvar__input envvar__key',
        type: 'text',
        placeholder: 'KEY_NAME',
        ...bindValue(row.key),
      }),
      reactive(row.reveal, (reveal) =>
        input({
          className: 'envvar__input envvar__value',
          type: reveal ? 'text' : 'password',
          placeholder: 'value',
          ...bindValue(row.value),
        })
      ),
      div(
        { className: 'envvar__scope-toggle' },
        button(
          {
            className: `btn envvar__scope${scope === 'runtime' ? ' envvar__scope--active' : ''}`,
            onclick: () => {
              row.scope.value = 'runtime';
            },
            title: 'Available in the running pod only',
          },
          'Runtime'
        ),
        button(
          {
            className: `btn envvar__scope${scope === 'build' ? ' envvar__scope--active' : ''}`,
            onclick: () => {
              row.scope.value = 'build';
            },
            title: 'Available during build only — never reaches the pod',
          },
          'Build'
        )
      ),
      reactive(row.reveal, (reveal) =>
        button(
          {
            className: 'btn',
            onclick: () => {
              row.reveal.value = !row.reveal.value;
            },
          },
          reveal ? 'Hide' : 'Reveal'
        )
      ),
      button(
        { className: 'btn envvar__remove', onclick: onRemove },
        'Remove'
      )
    )
  );
}
