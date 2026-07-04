import { div, h2, p, button, input, label, span } from 'elit/el';
import { reactive, createState } from 'elit/state';
import type { VNode } from 'elit';
import type { Project } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

type ScriptsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready' };

/**
 * One row in the editable scripts table. `name` is the script key (e.g.
 * "start", "build", "dev"), `value` is the command string. Reuses the envvar
 * row layout — same input/spacing — but adds two radio columns for picking
 * which script runs at build and start.
 */
interface ScriptDraftRow {
  name: string;
  value: string;
}

/**
 * npm script-name rules: leading letter/underscore, then letters/digits/
 * underscores/hyphens/colons. We're slightly more permissive than strict
 * npm (allow uppercase) because real-world package.jsons use names like
 * "build:prod" — the server validates the same way.
 */
const SCRIPT_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_:-]*$/;

/**
 * "Skip build" sentinel. Stored as a regular string on the buildScript
 * state but rendered as a radio at the top of the column. Server treats
 * '' as "no build step".
 */
const SKIP_BUILD = '';

/**
 * "Skip install" sentinel. Same shape as SKIP_BUILD — empty string means
 * "no extra install step, just the engine default (npm ci / bun install)".
 * The engine's native install always runs; this only controls whether an
 * ADDITIONAL `npm run <installScript>` runs after it.
 */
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
 */
export function ScriptsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<ScriptsState>({ kind: 'loading' });
  const draft = createState<ScriptDraftRow[]>([]);
  /** Name of the script selected as the runtime entrypoint. Always a key in draft. */
  const startScript = createState<string>('start');
  /**
   * Name of the script selected for the build step, or '' to skip build.
   * Must be either '' or a key in draft when saving.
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
    draft.value = Object.entries(source).map(([name, value]) => ({ name, value }));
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
    draft.value = [...draft.value, { name: '', value: '' }];
  }

  function removeRow(index: number): void {
    const removed = draft.value[index];
    const next = draft.value.filter((_, i) => i !== index);
    draft.value = next;
    // If we just removed the row selected for start/build/install, fall back
    // to sensible defaults so the radios never point at a missing row.
    if (removed && startScript.value === removed.name) {
      startScript.value = next[0]?.name ?? '';
    }
    if (removed && buildScript.value === removed.name) {
      buildScript.value = next.find((r) => r.name === 'build')?.name ?? SKIP_BUILD;
    }
    if (removed && installScript.value === removed.name) {
      installScript.value = SKIP_INSTALL;
    }
  }

  function updateName(index: number, name: string): void {
    const old = draft.value[index];
    if (!old) return;
    draft.value = draft.value.map((row, i) => (i === index ? { ...row, name } : row));
    // Keep radio selections pointing at the renamed row. Without this the
    // radios would still reference the old name and look detached.
    if (startScript.value === old.name) startScript.value = name;
    if (buildScript.value === old.name) buildScript.value = name;
    if (installScript.value === old.name) installScript.value = name;
  }

  function updateValue(index: number, value: string): void {
    draft.value = draft.value.map((row, i) => (i === index ? { ...row, value } : row));
  }

  function pickStart(name: string): void {
    startScript.value = name;
  }

  function pickBuild(name: string): void {
    buildScript.value = name;
  }

  function pickInstall(name: string): void {
    installScript.value = name;
  }

  async function onSave() {
    if (saving.value) return;
    const rows = draft.value;
    const customScripts: Record<string, string> = {};
    for (const row of rows) {
      const name = row.name.trim();
      const value = row.value;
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
    // startScript must point at an existing row (unless there are zero rows,
    // which we reject separately below — there's no valid start with no scripts).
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
        reactive(unavailable, (isUnavailable) =>
          isUnavailable
            ? p(
                { className: 'muted' },
                'Script editing is only available for projects uploaded as a zip. Git-sourced projects use the scripts in their repository directly.'
              )
            : div()
        ),
        reactive(unavailable, (isUnavailable) => {
          if (isUnavailable) return div();
          return reactive(draft, (rows) => {
            if (rows.length === 0) {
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
              ...rows.map((row, i) =>
                div(
                  { className: 'envvar__row' },
                  div(
                    { className: 'scripts__radio-cell' },
                    input({
                      type: 'radio',
                      name: 'install-script',
                      className: 'scripts__radio',
                      checked: installScript.value === row.name,
                      onchange: () => pickInstall(row.name),
                      title: 'Run this script after the default install (npm ci / bun install)',
                    })
                  ),
                  div(
                    { className: 'scripts__radio-cell' },
                    input({
                      type: 'radio',
                      name: 'build-script',
                      className: 'scripts__radio',
                      checked: buildScript.value === row.name,
                      onchange: () => pickBuild(row.name),
                      title: 'Run this script during the build step',
                    })
                  ),
                  div(
                    { className: 'scripts__radio-cell' },
                    input({
                      type: 'radio',
                      name: 'start-script',
                      className: 'scripts__radio',
                      checked: startScript.value === row.name,
                      onchange: () => pickStart(row.name),
                      title: 'Run this script at startup',
                    })
                  ),
                  input({
                    className: 'envvar__input envvar__key scripts__name-input',
                    type: 'text',
                    value: row.name,
                    placeholder: 'script-name',
                    oninput: (e: Event) => updateName(i, (e.target as HTMLInputElement).value),
                  }),
                  input({
                    className: 'envvar__input envvar__value',
                    type: 'text',
                    value: row.value,
                    placeholder: 'command (e.g. node server.js)',
                    oninput: (e: Event) => updateValue(i, (e.target as HTMLInputElement).value),
                  }),
                  button(
                    {
                      className: 'btn envvar__remove',
                      onclick: () => removeRow(i),
                    },
                    'Remove'
                  )
                )
              ),
              // Skip options sit below the rows so they read as a
              // column-wide "none of the above" choice. Start has no skip
              // (one is always required); Install and Build do. Column
              // order matches the header: Install / Build / (empty for Start).
              div(
                { className: 'envvar__row scripts__skip-row' },
                div(
                  { className: 'scripts__radio-cell' },
                  input({
                    type: 'radio',
                    name: 'install-script',
                    className: 'scripts__radio',
                    checked: installScript.value === SKIP_INSTALL,
                    onchange: () => pickInstall(SKIP_INSTALL),
                    title: 'Skip the extra install step (engine default install still runs)',
                  })
                ),
                div(
                  { className: 'scripts__radio-cell' },
                  input({
                    type: 'radio',
                    name: 'build-script',
                    className: 'scripts__radio',
                    checked: buildScript.value === SKIP_BUILD,
                    onchange: () => pickBuild(SKIP_BUILD),
                    title: 'Skip the build step entirely',
                  })
                ),
                div({ className: 'scripts__radio-cell' }, ''),
                label(
                  { className: 'scripts__skip-label' },
                  'Skip install / build (engine default install still runs; build step optional)'
                )
              )
            );
          });
        }),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text
              )
            : div()
        ),
        reactive(unavailable, (isUnavailable) =>
          isUnavailable
            ? div()
            : div(
                { className: 'envvar__actions' },
                reactive(saving, (s) =>
                  button(
                    {
                      className: 'btn btn--primary',
                      onclick: onSave,
                      disabled: s,
                    },
                    s ? 'Saving…' : 'Save scripts'
                  )
                )
              )
        )
      );
    })
  );
}
