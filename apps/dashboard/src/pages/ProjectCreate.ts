import { div, h1, p, form, input, button, label, select, option, span } from 'elit/el';
import { createState, reactive, bindValue } from 'elit/state';
import { router } from '../router.ts';
import { api } from '../api/client.ts';
import { GitHubRepoPicker } from '../components/GitHubRepoPicker.ts';
import { inspectZip, detectEngine } from '../utils/zip-inspect.ts';
import type { Engine, GitHubRepo } from '@web-deploy/shared-types';

/**
 * Engines the user can pick from. Framework is intentionally NOT in this
 * list — every new project goes through the universal engine-based
 * Dockerfile (auto), so build/start commands follow whatever the project's
 * package.json (or deno.json for deno) declares.
 *
 *   node — npm ci || npm install; npm run build --if-present; npm start
 *   bun  — bun install (--frozen-lockfile when lockfile present); bun run start
 *   deno — deno task start (Deno resolves npm: specifiers at task time)
 */
const ENGINES: Engine[] = ['node', 'deno', 'bun'];

/**
 * Client-side mirror of the server's DEFAULT_MAX_ZIP_BYTES. The server still
 * validates the actual byte count (see routes/projects.ts), so this is purely
 * a pre-flight UX guard — picking a larger file shows an error before we
 * waste time uploading.
 */
const MAX_ZIP_BYTES = 100 * 1024 * 1024;

type Tab = 'import' | 'manual';

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function ProjectCreatePage() {
  const tab = createState<Tab>('import');
  // Shared across both tabs — name + engine apply to either flow, and
  // error/loading are page-level concerns.
  const name = createState('');
  const engine = createState<Engine>('node');
  const error = createState('');
  const loading = createState(false);

  // Import-only state.
  const repo = createState('');
  const branch = createState('main');
  const selectedRepoFullName = createState<string | null>(null);

  // Manual-only state — zip bytes are kept in memory until submit. We store
  // the raw ArrayBuffer because the file input may be cleared by the browser
  // (or the user may navigate away), but we never want to re-read the file
  // from disk mid-submit.
  const zipBytes = createState<ArrayBuffer>(new ArrayBuffer(0));
  const zipFileName = createState('');
  // True while we're peeking at the zip's package.json between file-pick
  // and form-reveal. Surfaced as an "Inspecting…" hint so the user knows
  // why the form hasn't appeared yet.
  const zipInspecting = createState(false);
  // True once the user has manually changed the engine dropdown on either
  // tab. When set, the zip inspector's auto-detect is suppressed — we
  // respect the user's explicit choice over inferred metadata.
  const engineTouched = createState(false);

  function onRepoSelected(repoPick: GitHubRepo) {
    selectedRepoFullName.value = repoPick.fullName;
    // Default project name = repo's name segment (after the slash).
    const nameSegment = repoPick.fullName.split('/')[1] ?? repoPick.fullName;
    name.value = nameSegment;
    repo.value = repoPick.fullName;
    branch.value = repoPick.defaultBranch;
    error.value = '';
  }

  function onEngineChanged(next: Engine) {
    engine.value = next;
    engineTouched.value = true;
  }

  async function onFileSelected(e: Event) {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    if (!file) {
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspecting.value = false;
      return;
    }
    if (file.size > MAX_ZIP_BYTES) {
      error.value = `Zip is ${formatBytes(file.size)} — max is ${formatBytes(MAX_ZIP_BYTES)}.`;
      el.value = '';
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspecting.value = false;
      return;
    }
    error.value = '';
    zipFileName.value = file.name;
    zipInspecting.value = true;
    // Hide any previous form fields while we re-inspect, so the user
    // doesn't briefly see stale name/engine values from a previous zip.
    zipBytes.value = new ArrayBuffer(0);

    const bytes = await file.arrayBuffer();

    // Picking a (new) zip is treated as a fresh start: any name the user
    // typed for a previous zip is wiped so detection can re-run cleanly.
    // Engine "touched" flag is also reset so detection wins for the new
    // project — picking a different project's zip almost certainly means
    // the previous engine choice no longer applies.
    name.value = '';
    engineTouched.value = false;

    // Run inspection BEFORE revealing the form. This way, when the name
    // input + engine select render, they read the detected values from
    // state directly at render time — no reliance on bindValue reacting
    // to a post-render state change.
    let detectedName = '';
    let detectedEngine: Engine | null = null;
    try {
      const inspection = await inspectZip(bytes);
      if (
        inspection.packageJson &&
        typeof inspection.packageJson['name'] === 'string' &&
        inspection.packageJson['name'].trim()
      ) {
        detectedName = inspection.packageJson['name'].trim();
      }
      detectedEngine = detectEngine(inspection.packageJson, inspection.files);
    } catch (err) {
      console.warn('[ProjectCreate] zip inspection failed:', err);
    }

    name.value = detectedName || file.name.replace(/\.zip$/i, '');
    if (detectedEngine) {
      engine.value = detectedEngine;
    }

    // Reveal the form fields with values already populated.
    zipBytes.value = bytes;
    zipInspecting.value = false;
  }

  async function onSubmitImport(e: Event) {
    e.preventDefault();
    if (loading.value) return;
    error.value = '';
    if (!name.value.trim() || !repo.value.trim()) {
      error.value = 'Name and repo are required';
      return;
    }
    loading.value = true;
    try {
      const project = await api.createProject({
        name: name.value.trim(),
        // No framework sent — server defaults to 'auto' which routes
        // through the universal engine Dockerfile.
        engine: engine.value,
        gitSource: {
          provider: 'github',
          repo: repo.value.trim(),
          branch: branch.value.trim() || 'main',
        },
      });
      router.push(`/projects/${project.id}`);
    } catch (err) {
      error.value = (err as Error).message;
      loading.value = false;
    }
  }

  async function onSubmitManual(e: Event) {
    e.preventDefault();
    if (loading.value) return;
    error.value = '';
    if (!name.value.trim()) {
      error.value = 'Name is required';
      return;
    }
    if (zipBytes.value.byteLength === 0) {
      error.value = 'Please choose a zip file';
      return;
    }
    loading.value = true;
    try {
      const project = await api.createProjectFromZip(
        { name: name.value.trim(), engine: engine.value },
        zipBytes.value
      );
      router.push(`/projects/${project.id}`);
    } catch (err) {
      error.value = (err as Error).message;
      loading.value = false;
    }
  }

  function switchTab(next: Tab) {
    if (tab.value === next) return;
    tab.value = next;
    // Wipe both tabs' state so values don't leak across. We keep `engine`
    // because it's a user preference, not a per-tab field. We also keep
    // `engineTouched` for the same reason — once the user has chosen an
    // engine, we don't second-guess them on tab switch.
    name.value = '';
    error.value = '';
    selectedRepoFullName.value = null;
    repo.value = '';
    branch.value = 'main';
    zipBytes.value = new ArrayBuffer(0);
    zipFileName.value = '';
    zipInspecting.value = false;
  }

  return div(
    { className: 'container container--narrow' },
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'New project'),
      button({ className: 'btn', onclick: () => router.push('/projects') }, 'Back')
    ),
    div(
      { className: 'create-tabs' },
      reactive(tab, (t) =>
        div(
          button(
            {
              className: `create-tabs__tab${t === 'import' ? ' create-tabs__tab--active' : ''}`,
              onclick: () => switchTab('import'),
              type: 'button',
            },
            'Import from GitHub'
          ),
          button(
            {
              className: `create-tabs__tab${t === 'manual' ? ' create-tabs__tab--active' : ''}`,
              onclick: () => switchTab('manual'),
              type: 'button',
            },
            'Manual upload'
          )
        )
      )
    ),
    reactive(tab, (t) => {
      if (t === 'import') {
        return div(
          p(
            { className: 'muted' },
            'Pick a repo from your GitHub account. We will create the project with sensible defaults — you can rename it before creating.'
          ),
          GitHubRepoPicker({
            onSelect: onRepoSelected,
            selectedFullName: selectedRepoFullName.value,
          }),
          // Wrap the conditional form in a stable div root: Elit's reactive()
          // locks the root tagName from the initial render. If we returned
          // div() initially and form() after selection, the form's onsubmit
          // would be attached to a <div> that never becomes a real <form>,
          // and type=submit buttons would silently do nothing.
          reactive(selectedRepoFullName, (sel) =>
            div(
              sel
                ? [
                    renderImportForm({
                      name,
                      engine,
                      repo,
                      branch,
                      error,
                      loading,
                      onEngineChanged,
                      onSubmit: onSubmitImport,
                    }),
                  ]
                : []
            )
          )
        );
      }
      // Manual tab — wrapped in a stable div for the same reason as above:
      // the outer reactive(tab) locks its root tag from the initial 'import'
      // render (a div). Returning form() directly here would attach the
      // form's submit handler to that locked div.
      return div(
        p(
          { className: 'muted' },
          'Upload a zip of your project. We peek at package.json to pre-fill the project name + engine — feel free to override. Build + start commands are read from package.json (node/bun) or deno.json (deno) — make sure your project has a `start` script (and ideally `build`). Re-uploading later triggers a fresh deployment.'
        ),
        renderManualForm({
          name,
          engine,
          zipFileName,
          zipBytes,
          zipInspecting,
          error,
          loading,
          onEngineChanged,
          onFileSelected,
          onSubmit: onSubmitManual,
        })
      );
    })
  );
}

interface EngineFieldProps {
  engine: ReturnType<typeof createState<Engine>>;
  onEngineChanged: (next: Engine) => void;
  idSuffix: string;
}

/**
 * Engine dropdown. Wrapped in `reactive(engine, ...)` so programmatic
 * updates (from zip inspection's auto-detect) re-render the <option selected>
 * markers — without this, setting engine.value would update state but the
 * visible selection wouldn't follow.
 */
function renderEngineField(props: EngineFieldProps) {
  const { engine, onEngineChanged, idSuffix } = props;
  return div(
    { className: 'form__field' },
    label({ for: `engine-${idSuffix}` }, 'Engine'),
    reactive(engine, (en) =>
      select(
        {
          id: `engine-${idSuffix}`,
          onchange: (e: Event) => {
            onEngineChanged((e.target as HTMLSelectElement).value as Engine);
          },
        },
        ...ENGINES.map((opt) => option({ value: opt, selected: opt === en }, opt))
      )
    ),
    p(
      { className: 'muted form__hint' },
      'Build + start commands come from your package.json (node/bun) or deno.json (deno). Make sure your project has a `start` script (and ideally `build`).'
    )
  );
}

interface ImportFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  repo: ReturnType<typeof createState<string>>;
  branch: ReturnType<typeof createState<string>>;
  error: ReturnType<typeof createState<string>>;
  loading: ReturnType<typeof createState<boolean>>;
  onEngineChanged: (next: Engine) => void;
  onSubmit: (e: Event) => void;
}

/**
 * Import-from-GitHub form. Rendered after the user picks a repo. Fields
 * are pre-filled by the picker but remain editable post-pick (the user
 * might want a different project name than the repo name).
 *
 * Framework is intentionally absent — new projects always go through the
 * universal engine-based Dockerfile (server-side default 'auto').
 */
function renderImportForm(props: ImportFormProps) {
  const { name, engine, repo, branch, error, loading, onEngineChanged, onSubmit } = props;
  return form(
    { className: 'form form--import', onsubmit: onSubmit },
    div(
      { className: 'form__field' },
      label({ for: 'name' }, 'Project name'),
      input({ id: 'name', type: 'text', placeholder: 'my-app', ...bindValue(name) }),
      p(
        { className: 'muted form__hint' },
        'Defaulted from the repo name — feel free to rename.'
      )
    ),
    renderEngineField({ engine, onEngineChanged, idSuffix: 'import' }),
    div(
      { className: 'form__field' },
      label({ for: 'repo' }, 'Git repo (owner/name)'),
      input({
        id: 'repo',
        type: 'text',
        placeholder: 'vercel/next.js',
        ...bindValue(repo),
        readOnly: true,
      }),
      span(
        { className: 'muted form__hint' },
        'Locked — picked from GitHub. Switch tabs to enter a different repo.'
      )
    ),
    div(
      { className: 'form__field' },
      label({ for: 'branch' }, 'Branch'),
      input({ id: 'branch', type: 'text', placeholder: 'main', ...bindValue(branch) })
    ),
    reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
    reactive(loading, (l) =>
      button(
        { type: 'submit', disabled: l, className: 'btn btn--primary' },
        l ? 'Creating...' : 'Create project'
      )
    )
  );
}

interface ManualFormProps {
  name: ReturnType<typeof createState<string>>;
  engine: ReturnType<typeof createState<Engine>>;
  zipFileName: ReturnType<typeof createState<string>>;
  zipBytes: ReturnType<typeof createState<ArrayBuffer>>;
  zipInspecting: ReturnType<typeof createState<boolean>>;
  error: ReturnType<typeof createState<string>>;
  loading: ReturnType<typeof createState<boolean>>;
  onEngineChanged: (next: Engine) => void;
  onFileSelected: (e: Event) => void;
  onSubmit: (e: Event) => void;
}

/**
 * Zip-upload form. No git URL fields — the user picks a .zip from disk,
 * we read it into memory, peek at package.json to pre-fill name + engine,
 * and POST it raw to /api/projects/upload-zip.
 *
 * Progressive disclosure: only the file picker is shown until a zip is
 * chosen. Once `zipBytes` is non-empty, the name + engine fields + submit
 * button reveal with values auto-filled from the zip's package.json.
 *
 * The file input is uncontrolled (we don't bindValue it) because we want
 * the browser's native picker UX, and we capture the bytes on `change`
 * rather than on submit.
 */
function renderManualForm(props: ManualFormProps) {
  const { name, engine, zipFileName, zipBytes, zipInspecting, error, loading, onEngineChanged, onFileSelected, onSubmit } = props;
  return form(
    { className: 'form form--manual', onsubmit: onSubmit },
    div(
      { className: 'form__field' },
      label({ for: 'zip' }, 'Project zip'),
      input({
        id: 'zip',
        type: 'file',
        accept: '.zip,application/zip',
        onchange: onFileSelected,
      }),
      p(
        { className: 'muted form__hint' },
        `Max ${formatBytes(MAX_ZIP_BYTES)}. Include everything your build needs at the repo root — we extract with \`unzip\` and pass through to the engine's Dockerfile.`
      ),
      // Visible "what's picked" indicator — the file input itself doesn't
      // show the filename once the user navigates away. Also surfaces the
      // "Inspecting…" hint while we're reading package.json so the user
      // knows why the form hasn't revealed yet.
      reactive(zipFileName, (fn) =>
        div(
          fn
            ? [
                span(
                  { className: 'muted' },
                  `Selected: ${fn}`
                ),
                reactive(zipInspecting, (inspecting) =>
                  div(
                    inspecting
                      ? [span({ className: 'muted' }, 'Inspecting package.json…')]
                      : []
                  )
                ),
              ]
            : []
        )
      )
    ),
    // Wrap the post-pick section in a stable div root: Elit's reactive()
    // locks the root tagName from the initial render, and we always return
    // a div() whether the inner list is empty or not. The empty-vs-filled
    // transition therefore swaps children under the same div, not the root
    // tag itself.
    reactive(zipBytes, (bytes) =>
      div(
        bytes.byteLength > 0
          ? [
              div(
                { className: 'form__field' },
                label({ for: 'name' }, 'Project name'),
                input({ id: 'name', type: 'text', placeholder: 'my-app', ...bindValue(name) }),
                p(
                  { className: 'muted form__hint' },
                  'Auto-filled from package.json — override freely.'
                )
              ),
              renderEngineField({ engine, onEngineChanged, idSuffix: 'manual' }),
              reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
              reactive(loading, (l) =>
                button(
                  { type: 'submit', disabled: l, className: 'btn btn--primary' },
                  l ? 'Uploading...' : 'Create project'
                )
              ),
            ]
          : [
              // Pre-pick errors (e.g. "zip too large") still need to be
              // visible, so the user knows why nothing revealed.
              reactive(error, (e) => div(e ? [p({ className: 'form__error' }, e)] : [])),
            ]
      )
    )
  );
}
