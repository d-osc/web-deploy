import { div, h2, p, button, input, label, span } from '@elitjs/el';
import { reactive, createState, bindValue } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { Project } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

/**
 * Internal State<T> type — elit/state doesn't export `State` directly, so we
 * derive it from createState via ReturnType. Same pattern as EnvVars.ts.
 */
type State<T> = ReturnType<typeof createState<T>>;

type ScriptsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready' };

/**
 * One row in the editable scripts table. Each field is its own state cell so
 * `bindValue` can update the DOM directly without re-rendering the parent
 * (which would steal focus on every keystroke). See EnvVars.ts for the
 * detailed rationale — same pattern.
 */
interface ScriptDraftRow {
  name: State<string>;
  value: State<string>;
}

/**
 * npm script-name rules: leading letter/underscore, then letters/digits/
 * underscores/hyphens/colons. We're slightly more permissive than strict
 * npm (allow uppercase) because real-world package.jsons use names like
 * "build:prod" — the server validates the same way.
 */
const SCRIPT_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_:-]*$/;

/** "Skip build" sentinel — empty string means "no build step". */
const SKIP_BUILD = '';

/** "Skip install" sentinel — empty string means "no extra install step". */
const SKIP_INSTALL = '';

/**
 * Scripts tab — editable list of package.json scripts for zip-sourced
 * projects. Mirrors EnvVars.ts structure (state machine + draft rows +
 * add/remove/save) with two extra columns of radios for picking the
 * build and start entrypoints.
 *
 * Draft sync: initial state comes from `customScripts` if set (user has
 * saved overrides), else `detectedScripts` (raw extraction from the
 * uploaded zip). Radios start from `startScript` / `buildScript` on the
 * project, falling back to 'start' / 'build' defaults.
 *
 * Save sends the FULL final scripts object (not a diff). Server replaces
 * package.json's scripts field wholesale at build time.
 *
 * Unavailable state: git-sourced projects don't extract detectedScripts
 * (would need a clone at create time). For those, we hide the entire
 * editor and the Add-script button — only the heading + a "not available
 * for git projects" message is shown.
 */
export function ScriptsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<ScriptsState>({ kind: 'loading' });
  const rows = createState<ScriptDraftRow[]>([]);
  /** Name of the script selected as the runtime entrypoint. Always a key in rows. */
  const startScript = createState<string>('start');
  /**
   * Name of the script selected for the build step, or '' to skip build.
   * Must be either '' or a key in rows when saving.
   */
  const buildScript = createState<string>('build');
  /**
   * Name of the script run AFTER the default install (npm ci / bun install),
   * or '' to skip the extra step. Engine native install always runs; this
   * only adds an extra `npm run <installScript>` after it.
   */
  const installScript = createState<string>('');
  const saving = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);
  /** Set once after reload — true for legacy/git projects without detectedScripts. */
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
      // Git-sourced projects don't extract scripts (would need a clone at
      // create time — separate slice). For zip projects, the server backfills
      // detectedScripts lazily on first GET, so it should always be set
      // (possibly empty {}). If it's still missing for a zip project, the
      // backfill failed (corrupt zip / missing file) — show a different
      // message so the user isn't told "this is git-only" by mistake.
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
    // If we just removed the row selected for start/build/install, fall back
    // to sensible defaults so the radios never point at a missing row.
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
        // Git-sourced (or legacy) projects: no detectedScripts means there's
        // nothing to edit. Show only the heading + explanatory message.
        // Hiding the Add-script button here is important — without this,
        // clicking Add-script on a git project silently no-ops (rows state
        // updates but the editor is hidden) and looks broken.
        if (isUnavailable) {
          return div(
            div(
              { className: 'page__header page__header--compact' },
              h2({ className: 'detail__heading' }, 'Scripts')
            ),
            p(
              { className: 'muted' },
              'Script editing is only available for projects uploaded as a zip. Git-sourced projects use the scripts in their repository directly.'
            )
          );
        }
        return div(
          div(
            { className: 'page__header page__header--compact' },
            h2({ className: 'detail__heading' }, 'Scripts'),
            button({ className: 'btn', onclick: addRow }, 'Add script')
          ),
          p(
            { className: 'muted' },
            'Edit the package.json scripts that run at install, build, and startup. Pick one script as the runtime entrypoint (Start), and optionally one each for the install and build steps — or skip them entirely. Save before deploying.'
          ),
          reactive(rows, (rowList) => {
            if (rowList.length === 0) {
              return p(
                { className: 'muted' },
                'No scripts yet. Click "Add script" to define one.'
              );
            }
            return div(
              { className: 'envvars' },
              // Column header row — only shown once, above the editable rows.
              // Order mirrors the actual execution sequence: install → build → start.
              div(
                { className: 'scripts__header' },
                span({ className: 'scripts__col scripts__col--radio' }, 'Install'),
                span({ className: 'scripts__col scripts__col--radio' }, 'Build'),
                span({ className: 'scripts__col scripts__col--radio' }, 'Start'),
                span({ className: 'scripts__col scripts__col--name' }, 'Name'),
                span({ className: 'scripts__col scripts__col--value' }, 'Command'),
                span({ className: 'scripts__col scripts__col--action' }, '')
              ),
              ...rowList.map((row, i) =>
                renderScriptRow(
                  row,
                  () => removeRow(i),
                  startScript,
                  buildScript,
                  installScript
                )
              ),
              // Skip options sit below the rows so they read as a
              // column-wide "none of the above" choice. Start has no skip
              // (one is always required); Install and Build do. Column
              // order matches the header: Install / Build / (empty for Start).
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
                      onchange: () => {
                        installScript.value = SKIP_INSTALL;
                      },
                      title: 'Skip the extra install step (engine default install still runs)',
                    })
                  )
                ),
                reactive(buildScript, (sel) =>
                  div(
                    { className: 'scripts__radio-cell' },
                    input({
                      type: 'radio',
                      name: 'build-script',
                      className: 'scripts__radio',
                      checked: sel === SKIP_BUILD,
                      onchange: () => {
                        buildScript.value = SKIP_BUILD;
                      },
                      title: 'Skip the build step entirely',
                    })
                  )
                ),
                div({ className: 'scripts__radio-cell' }, ''),
                label(
                  { className: 'scripts__skip-label' },
                  'Skip install / build (engine default install still runs; build step optional)'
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
            reactive(saving, (sv) =>
              button(
                {
                  className: 'btn btn--primary',
                  onclick: onSave,
                  disabled: sv,
                },
                sv ? 'Saving…' : 'Save scripts'
              )
            )
          )
        );
      });
    })
  );
}

/**
 * Render one editable script row. Each radio cell is wrapped in its own
 * `reactive()` so clicking a radio (which mutates startScript/buildScript/
 * installScript) actually re-renders the radios to reflect the new selection.
 *
 * Name input is the tricky bit: we DON'T use bindValue because we also need
 * to sync radio selections when the user renames a selected row (otherwise
 * startScript could point at a name that no longer exists in the rows). The
 * manual oninput handler captures the old name BEFORE updating state, then
 * follows the rename through start/build/install if needed. No reactive()
 * watches `row.name`, so updating its value doesn't trigger a parent
 * re-render — focus is preserved across keystrokes.
 *
 * Value input uses plain bindValue — no radio-sync needed there.
 */
function renderScriptRow(
  row: ScriptDraftRow,
  onRemove: () => void,
  startScript: State<string>,
  buildScript: State<string>,
  installScript: State<string>
): VNode {
  return div(
    { className: 'envvar__row' },
    reactive(installScript, (sel) =>
      div(
        { className: 'scripts__radio-cell' },
        input({
          type: 'radio',
          name: 'install-script',
          className: 'scripts__radio',
          checked: sel === row.name.value,
          onchange: () => {
            installScript.value = row.name.value;
          },
          title: 'Run this script after the default install (npm ci / bun install)',
        })
      )
    ),
    reactive(buildScript, (sel) =>
      div(
        { className: 'scripts__radio-cell' },
        input({
          type: 'radio',
          name: 'build-script',
          className: 'scripts__radio',
          checked: sel === row.name.value,
          onchange: () => {
            buildScript.value = row.name.value;
          },
          title: 'Run this script during the build step',
        })
      )
    ),
    reactive(startScript, (sel) =>
      div(
        { className: 'scripts__radio-cell' },
        input({
          type: 'radio',
          name: 'start-script',
          className: 'scripts__radio',
          checked: sel === row.name.value,
          onchange: () => {
            startScript.value = row.name.value;
          },
          title: 'Run this script at startup',
        })
      )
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
        // Follow the rename through radio selections — otherwise renaming
        // "start" to "go" would leave startScript pointing at the stale
        // name "start" and validation would fail on save.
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
        className: 'btn envvar__remove',
        onclick: onRemove,
      },
      'Remove'
    )
  );
}
