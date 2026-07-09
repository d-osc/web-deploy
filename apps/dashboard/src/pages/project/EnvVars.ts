import { div, p, button, input, span, svgSvg, svgPath, svgRect, svgCircle, svgPolyline } from '@elitjs/el';
import { reactive, createState, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { EnvVarListItem, EnvVarScope } from '@web-deploy/shared-types';

type State<T> = ReturnType<typeof createState<T>>;
import { api } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

type EnvState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready' };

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
 * Redesign: PageHeader + a single Section. Rows are flat `.envvar-card`
 * cards (5 columns: KEY | VALUE | scope toggle | reveal | remove). Build
 * rows get a left accent stripe so scope is scannable. Per-field state cells
 * preserved (same focus-preservation pattern as before).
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
        PageHeader({
          icon: KeyIcon(18),
          title: 'Environment Variables',
          subtitle: 'Secrets exposed to build & runtime. Values are masked when not revealed.',
          actions: [
            button({ className: 'btn btn--ghost', onclick: addRow }, 'Add variable'),
          ],
        }),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text,
              )
            : null,
        ),
        Section(
          {
            title: 'Variables',
            subtitle: `${rows.value.length} variable${rows.value.length === 1 ? '' : 's'}`,
          },
          div(
            { className: 'form__hint' },
            strong('Runtime'),
            ' vars reach the running pod. ',
            strong('Build'),
            ' vars (NPM_TOKEN, etc.) reach the build step only — never leak to the pod. Save before deploying.',
          ),
          reactive(rows, (rowList) => {
            if (rowList.length === 0) {
              return p(
                { className: 'muted' },
                'No variables yet. Click "Add variable" to define one.',
              );
            }
            return div(
              { className: 'envvar-list' },
              ...rowList.map((row, i) => renderRow(row, i, () => removeRow(i))),
            );
          }),
          div(
            { className: 'envvar__actions', style: { marginTop: '12px' } },
            reactive(saving, (sv) =>
              button(
                {
                  className: 'btn btn--primary',
                  onclick: onSave,
                  disabled: sv,
                },
                sv ? 'Saving…' : 'Save variables',
              ),
            ),
          ),
        ),
      );
    }),
  );
}

/**
 * Render one env-var row. Each reactive-sensitive element is wrapped in its
 * own reactive() so typing in a key/value input (managed by bindValue, no
 * parent re-render) doesn't recreate sibling DOM. The whole row's className
 * depends on `scope` (for the --build accent stripe) so the row re-renders
 * on scope change — fine, because scope change is a click, not text input.
 */
function renderRow(row: EnvDraftRow, _index: number, onRemove: () => void): VNode {
  return reactive(row.scope, (scope) =>
    div(
      { className: `envvar-card${scope === 'build' ? ' envvar-card--build' : ''}` },
      input({
        className: 'envvar-card__key envvar__input form__input',
        type: 'text',
        placeholder: 'KEY_NAME',
        ...bindValue(row.key),
      }),
      reactive(row.reveal, (reveal) =>
        input({
          className: 'envvar-card__value envvar__input form__input',
          type: reveal ? 'text' : 'password',
          placeholder: 'value',
          ...bindValue(row.value),
        }),
      ),
      div(
        { className: 'envvar-card__actions' },
        div(
          { className: 'envvar__scope-toggle' },
          button(
            {
              className: `btn btn--sm envvar__scope${scope === 'runtime' ? ' envvar__scope--active' : ''}`,
              onclick: () => { row.scope.value = 'runtime'; },
              title: 'Available in the running pod only',
            },
            'Runtime',
          ),
          button(
            {
              className: `btn btn--sm envvar__scope${scope === 'build' ? ' envvar__scope--active' : ''}`,
              onclick: () => { row.scope.value = 'build'; },
              title: 'Available during build only — never reaches the pod',
            },
            'Build',
          ),
        ),
        reactive(row.reveal, (reveal) =>
          button(
            {
              className: 'btn btn--ghost btn--sm',
              onclick: () => { row.reveal.value = !row.reveal.value; },
              title: reveal ? 'Hide value' : 'Reveal value',
            },
            reveal ? EyeOffIcon(14) : EyeIcon(14),
          ),
        ),
        button(
          {
            className: 'btn btn--ghost btn--sm',
            onclick: onRemove,
            title: 'Remove this variable',
          },
          TrashIcon(14),
        ),
      ),
    ),
  );
}

function strong(text: string): VNode {
  // Wrapping <strong> via raw className for inline emphasis in the hint copy.
  return span({ style: { fontWeight: '600', color: 'var(--text)' } }, text);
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
    svgPath({ d: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4' }),
  );
}

function EyeIcon(size: number): VNode {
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
    svgPath({ d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' }),
    svgCircle({ cx: 12, cy: 12, r: 3 }),
  );
}

function EyeOffIcon(size: number): VNode {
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
    svgPath({ d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24' }),
    svgPath({ d: 'M1 1l22 22' }),
  );
}

function TrashIcon(size: number): VNode {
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
    svgPolyline({ points: '3 6 5 6 21 6' }),
    svgPath({ d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }),
    svgPath({ d: 'M10 11v6M14 11v6' }),
    svgPath({ d: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }),
  );
}
