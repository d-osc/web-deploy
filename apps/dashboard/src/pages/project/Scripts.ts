import { div, p, button, input, label, span, svgSvg, svgPath, svgPolyline } from '@elitjs/el';
import { reactive, createState, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { Project } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

type State<T> = ReturnType<typeof createState<T>>;

type ScriptsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready' };

interface ScriptDraftRow {
  name: State<string>;
  value: State<string>;
}

const SCRIPT_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_:-]*$/;
const SKIP_BUILD = '';
const SKIP_INSTALL = '';

/**
 * Scripts tab — editable list of package.json scripts for zip-sourced
 * projects. Mirrors EnvVars.ts structure with extra radio columns for
 * picking the install/build/start entrypoints.
 *
 * Redesign: PageHeader + single Section. Table-like grid (header row +
 * data rows) with refined visuals. All state shapes unchanged.
 */
export function ScriptsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<ScriptsState>({ kind: 'loading' });
  const rows = createState<ScriptDraftRow[]>([]);
  const startScript = createState<string>('start');
  const buildScript = createState<string>('build');
  const installScript = createState<string>('');
  const saving = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const unavailable = createState(false);

  function syncFromServer(project: Project): void {
    const source = project.customScripts ?? project.detectedScripts ?? {};
    rows.value = Object.entries(source).map(([name, value]) => ({
      name: createState(name),
      value: createState(value),
    }));
    startScript.value = project.startScript ?? 'start';
    buildScript.value = project.buildScript ?? (source.build ? 'build' : SKIP_BUILD);
    installScript.value = project.installScript ?? SKIP_INSTALL;
  }

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const project = await api.getProject(projectId);
      if (!project.detectedScripts && !project.customScripts) {
        unavailable.value = true;
        state.value = { kind: 'ready' };
        return;
      }
      unavailable.value = false;
      syncFromServer(project);
      state.value = { kind: 'ready' };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  function addRow(): void {
    rows.value = [
      ...rows.value,
      { name: createState(''), value: createState('') },
    ];
  }

  function removeRow(index: number): void {
    const removed = rows.value[index];
    const next = rows.value.filter((_, i) => i !== index);
    rows.value = next;
    if (removed && startScript.value === removed.name.value) {
      startScript.value = next[0]?.name.value ?? '';
    }
    if (removed && buildScript.value === removed.name.value) {
      buildScript.value = next.find((r) => r.name.value === 'build')?.name.value ?? SKIP_BUILD;
    }
    if (removed && installScript.value === removed.name.value) {
      installScript.value = SKIP_INSTALL;
    }
  }

  async function onSave() {
    if (saving.value) return;
    const currentRows = rows.value;
    const customScripts: Record<string, string> = {};
    for (const row of currentRows) {
      const name = row.name.value.trim();
      const value = row.value.value;
      if (!name) {
        message.value = {
          kind: 'error',
          text: 'Every script needs a name. Empty rows can\'t be saved.',
        };
        return;
      }
      if (!SCRIPT_NAME_PATTERN.test(name)) {
        message.value = {
          kind: 'error',
          text: `Invalid script name "${name}" — use letters, digits, hyphens, underscores, or colons. Must start with a letter or underscore.`,
        };
        return;
      }
      if (name in customScripts) {
        message.value = { kind: 'error', text: `Duplicate script name "${name}".` };
        return;
      }
      if (!value.trim()) {
        message.value = {
          kind: 'error',
          text: `Script "${name}" has an empty command. Set a value or remove the row.`,
        };
        return;
      }
      if (value.length > 1024) {
        message.value = {
          kind: 'error',
          text: `Script "${name}" is too long (max 1024 chars).`,
        };
        return;
      }
      customScripts[name] = value;
    }
    if (Object.keys(customScripts).length === 0) {
      message.value = {
        kind: 'error',
        text: 'Add at least one script — the runtime entrypoint has to point somewhere.',
      };
      return;
    }
    if (!(startScript.value in customScripts)) {
      message.value = {
        kind: 'error',
        text: 'Pick which script runs at startup (the "Start" radio must point at an existing row).',
      };
      return;
    }
    if (buildScript.value !== SKIP_BUILD && !(buildScript.value in customScripts)) {
      message.value = {
        kind: 'error',
        text: 'The "Build" radio must point at an existing row or "Skip build".',
      };
      return;
    }
    if (installScript.value !== SKIP_INSTALL && !(installScript.value in customScripts)) {
      message.value = {
        kind: 'error',
        text: 'The "Install" radio must point at an existing row or "Skip install".',
      };
      return;
    }
    saving.value = true;
    message.value = null;
    try {
      const updated = await api.updateProjectScripts(projectId, {
        customScripts,
        buildScript: buildScript.value,
        startScript: startScript.value,
        installScript: installScript.value,
      });
      syncFromServer(updated);
      message.value = {
        kind: 'success',
        text: 'Saved. New deployments will use these scripts.',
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
      return reactive(unavailable, (isUnavailable) => {
        if (isUnavailable) {
          return div(
            PageHeader({
              icon: TerminalIcon(18),
              title: 'Scripts',
              subtitle: 'Custom package.json scripts.',
            }),
            Section(
              { title: 'Scripts' },
              p(
                { className: 'muted' },
                'Script editing is only available for projects uploaded as a zip. Git-sourced projects use the scripts in their repository directly.',
              ),
            ),
          );
        }
        return div(
          PageHeader({
            icon: TerminalIcon(18),
            title: 'Scripts',
            subtitle: 'Pick which script runs at install, build, and startup.',
            actions: [
              button({ className: 'btn btn--ghost', onclick: addRow }, 'Add script'),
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
            { title: 'Scripts' },
            div(
              { className: 'form__hint' },
              'Use the radio columns to pick one ',
              span({ style: { fontWeight: '600', color: 'var(--text)' } }, 'Install'),
              ', ',
              span({ style: { fontWeight: '600', color: 'var(--text)' } }, 'Build'),
              ', and ',
              span({ style: { fontWeight: '600', color: 'var(--text)' } }, 'Start'),
              ' script. Skip Install / Build with the bottom row. Save before deploying.',
            ),
            reactive(rows, (rowList) => {
              if (rowList.length === 0) {
                return p(
                  { className: 'muted' },
                  'No scripts yet. Click "Add script" to define one.',
                );
              }
              return div(
                { className: 'scripts-table' },
                div(
                  { className: 'scripts-table__head' },
                  span({ className: 'scripts__col scripts__col--radio' }, 'Install'),
                  span({ className: 'scripts__col scripts__col--radio' }, 'Build'),
                  span({ className: 'scripts__col scripts__col--radio' }, 'Start'),
                  span({ className: 'scripts__col scripts__col--name' }, 'Name'),
                  span({ className: 'scripts__col scripts__col--value' }, 'Command'),
                  span({ className: 'scripts__col scripts__col--action' }, ''),
                ),
                ...rowList.map((row, i) =>
                  renderScriptRow(
                    row,
                    () => removeRow(i),
                    startScript,
                    buildScript,
                    installScript,
                  ),
                ),
                div(
                  { className: 'envvar__row scripts__skip-row' },
                  reactive(installScript, (sel) =>
                    div(
                      { className: 'scripts__radio-cell' },
                      input({
                        type: 'radio',
                        name: 'install-script',
                        className: 'scripts__radio',
                        checked: sel === SKIP_INSTALL,
                        onchange: () => { installScript.value = SKIP_INSTALL; },
                        title: 'Skip the extra install step',
                      }),
                    ),
                  ),
                  reactive(buildScript, (sel) =>
                    div(
                      { className: 'scripts__radio-cell' },
                      input({
                        type: 'radio',
                        name: 'build-script',
                        className: 'scripts__radio',
                        checked: sel === SKIP_BUILD,
                        onchange: () => { buildScript.value = SKIP_BUILD; },
                        title: 'Skip the build step entirely',
                      }),
                    ),
                  ),
                  div({ className: 'scripts__radio-cell' }, ''),
                  label(
                    { className: 'scripts__skip-label' },
                    'Skip install / build (engine default install still runs; build step optional)',
                  ),
                ),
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
                  sv ? 'Saving…' : 'Save scripts',
                ),
              ),
            ),
          ),
        );
      });
    }),
  );
}

function renderScriptRow(
  row: ScriptDraftRow,
  onRemove: () => void,
  startScript: State<string>,
  buildScript: State<string>,
  installScript: State<string>,
): VNode {
  return div(
    { className: 'envvar__row scripts-table__row' },
    reactive(installScript, (sel) =>
      div(
        { className: 'scripts__radio-cell' },
        input({
          type: 'radio',
          name: 'install-script',
          className: 'scripts__radio',
          checked: sel === row.name.value,
          onchange: () => { installScript.value = row.name.value; },
          title: 'Run this script after the default install',
        }),
      ),
    ),
    reactive(buildScript, (sel) =>
      div(
        { className: 'scripts__radio-cell' },
        input({
          type: 'radio',
          name: 'build-script',
          className: 'scripts__radio',
          checked: sel === row.name.value,
          onchange: () => { buildScript.value = row.name.value; },
          title: 'Run this script during the build step',
        }),
      ),
    ),
    reactive(startScript, (sel) =>
      div(
        { className: 'scripts__radio-cell' },
        input({
          type: 'radio',
          name: 'start-script',
          className: 'scripts__radio',
          checked: sel === row.name.value,
          onchange: () => { startScript.value = row.name.value; },
          title: 'Run this script at startup',
        }),
      ),
    ),
    input({
      className: 'envvar__input envvar__key scripts__name-input',
      type: 'text',
      placeholder: 'script-name',
      value: row.name.value,
      oninput: (e: Event) => {
        const next = (e.target as HTMLInputElement).value;
        const old = row.name.value;
        row.name.value = next;
        if (startScript.value === old) startScript.value = next;
        if (buildScript.value === old) buildScript.value = next;
        if (installScript.value === old) installScript.value = next;
      },
    }),
    input({
      className: 'envvar__input envvar__value',
      type: 'text',
      placeholder: 'command (e.g. node server.js)',
      ...bindValue(row.value),
    }),
    button(
      {
        className: 'btn btn--ghost btn--sm',
        onclick: onRemove,
        title: 'Remove this script',
      },
      TrashIcon(14),
    ),
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

function TerminalIcon(size: number): VNode {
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
    svgPolyline({ points: '4 17 10 11 4 5' }),
    svgPath({ d: 'M12 19h8' }),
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
