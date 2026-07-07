import { div, h2, h3, p, button, input, select, option, label, strong, code, ul, li, a } from 'elit/el';
import { reactive, createState, bindValue, computed } from 'elit/state';
import type { VNode } from 'elit';
import { ENGINE_VERSIONS, DEFAULT_ENGINE_VERSION, defaultEngineForFramework, type Engine, type Framework } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';
import { setCachedProject } from '../../state/project-cache.ts';
import { inspectZip } from '../../utils/zip-inspect.ts';

/**
 * Engines the user can switch a project to. Mirrors detect-engine.ts
 * SUPPORTED_ENGINES so what the dashboard offers matches what /api/config
 * advertises. Order matches ProjectCreate.ts for consistency.
 */
const ENGINES: Engine[] = [
  'node', 'bun', 'deno',
  'python', 'go', 'ruby', 'php', 'java', 'csharp', 'elixir',
];

/**
 * Frameworks the user can pick from. Mirrors server-side
 * SUPPORTED_FRAMEWORKS in detect-framework.ts AND the FRAMEWORKS list in
 * ProjectCreate.ts — kept in the same order (auto → SSR → backend → PHP →
 * Python → SPA → legacy) so the dropdown groups match across pages.
 *
 * The server re-validates against this list on PATCH /api/projects/:id, so
 * values not present here are 400'd. Legacy projects that hold an old
 * framework value still load (the select just shows it as unselected —
 * picking a new value replaces it on save).
 */
const FRAMEWORKS: Framework[] = [
  'auto',
  // SSR meta-frameworks
  'next', 'nuxt', 'sveltekit', 'remix', 'astro',
  // Backend
  'nestjs', 'express', 'fastify', 'hono', 'adonis', 'elysia',
  // PHP (informational for the UI; all route to php.ts server-side which
  // shares one Dockerfile. WordPress/Drupal/Joomla sites are also PHP.)
  'laravel', 'symfony', 'codeigniter', 'cakephp', 'yii',
  'laminas', 'phalcon', 'fuelphp', 'slim', 'lumen',
  'flight', 'fatfree', 'klein', 'mezzio', 'spiral',
  'swoole', 'wordpress', 'drupal', 'joomla',
  // Python (informational for the UI; all route to python.ts server-side
  // which shares one Dockerfile. WSGI/ASGI entrypoint is auto-detected.)
  'fastapi', 'django', 'flask', 'starlette', 'sanic',
  'falcon', 'litestar', 'quart', 'pyramid', 'bottle',
  // Go (informational for the UI; all route to go.ts server-side.)
  'gin', 'echo', 'fiber', 'chi', 'gorilla',
  'beego', 'buffalo', 'revel', 'goa', 'huma',
  'httprouter', 'encore', 'atreugo', 'gofr',
  // Java (informational for the UI; all route to java.ts server-side.)
  'spring', 'quarkus', 'micronaut', 'dropwizard', 'vertx',
  'play', 'javalin', 'struts', 'grails', 'helidon',
  'spark', 'ratpack', 'jersey', 'wicket',
  // Ruby (informational for the UI; all route to ruby.ts server-side.)
  'rails', 'sinatra', 'hanami', 'roda', 'padrino',
  'grape', 'camping',
  // Elixir (informational for the UI; all route to elixir.ts server-side.)
  'phoenix', 'plug', 'surface', 'ash', 'liveview',
  // C# / .NET (informational for the UI; all route to csharp.ts server-side.)
  'aspnet', 'blazor', 'signalr', 'orleans', 'nancy',
  'masstransit', 'umbraco', 'grpc', 'orchard',
  'servicestack', 'abp', 'wcf',
  // SPA
  'react', 'vue', 'angular', 'svelte', 'solid', 'preact', 'lit',
  // Legacy
  'elit', 'vite', 'static',
];

type SettingsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; provider: string; sourceKind?: 'git' | 'zip'; zipUploadedAt?: string };

const MAX_ZIP_BYTES = 100 * 1024 * 1024; // match server's maxZipBytes (100 MiB)

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Settings tab — rename project / change branch / switch framework / point at
 * a different repo (same provider). Provider is fixed; switching providers
 * requires delete + create.
 *
 * For zip-sourced projects, also renders a Re-upload section so the user can
 * push a fresh zip without going through ProjectCreate. The server endpoint
 * re-detects scripts + strip prefix and preserves the user's prior script
 * picks (start/build/install) when the named scripts still exist in the new
 * package.json.
 *
 * After a successful save, the cache is updated so the sidebar header repaints
 * with the new name on the next reactive tick.
 */
export function SettingsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<SettingsState>({ kind: 'loading' });
  // Draft fields are split into 4 independent states (instead of one object)
  // so each input can use `bindValue` — two-way binding that updates the
  // state value WITHOUT re-rendering the parent. Storing them in a single
  // object + reactive() wrapper would re-create the <input> on every
  // keystroke and steal focus after the first character.
  const draftName = createState('');
  const draftBranch = createState('');
  const draftFramework = createState('');
  const draftRepo = createState('');
  /**
   * Engine + version drafts. Initialized from the loaded project; updated
   * server-side on save. When the user changes engine, version auto-resets
   * to the new engine's default (old version is almost certainly invalid
   * for the new engine — node's '22' isn't a valid python tag, etc.).
   */
  const draftEngine = createState<Engine>('node');
  const draftEngineVersion = createState<string>(DEFAULT_ENGINE_VERSION.node);
  const busy = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  // ─── Re-upload zip state (zip projects only) ──────────────────────────────
  // Mirrors ProjectCreate's Manual upload flow but trimmed: file pick → inspect
  // → upload. We don't show the scripts editor here because the server
  // preserves the user's existing picks when the script names still resolve.
  const zipFileName = createState('');
  const zipBytes = createState<ArrayBuffer>(new ArrayBuffer(0));
  const zipInspecting = createState(false);
  const zipInspection = createState<{
    name: string;
    engine: string;
    scriptsCount: number;
  } | null>(null);
  const zipUploading = createState(false);
  const zipMessage = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const project = await api.getProject(projectId);
      draftName.value = project.name;
      draftBranch.value = project.gitSource.branch;
      draftFramework.value = project.framework;
      draftRepo.value = project.gitSource.repo;
      // Project.engine is `Engine | null | undefined` on the wire — every
      // project should have one set (server defaults to 'node'), but the
      // type-level optional means we defend here too.
      const engine: Engine = project.engine ?? 'node';
      draftEngine.value = engine;
      // Legacy projects created before engine-version selection land here
      // with engineVersion=undefined. Fall back to the engine's default so
      // the dropdown shows a sensible selection instead of empty.
      draftEngineVersion.value = project.engineVersion ?? DEFAULT_ENGINE_VERSION[engine];
      state.value = {
        kind: 'ready',
        provider: project.gitSource.provider,
        sourceKind: project.sourceKind,
        zipUploadedAt: project.zipUploadedAt,
      };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  /**
   * Engine dropdown handler. Resets version to the new engine's default
   * because version strings don't carry across engines — node's '22' isn't
   * a valid python tag, etc. The server re-validates on save and would 400
   * otherwise; pre-emptive reset avoids that round-trip.
   */
  function onEngineChanged(next: Engine) {
    draftEngine.value = next;
    draftEngineVersion.value = DEFAULT_ENGINE_VERSION[next];
  }

  function onEngineVersionChanged(next: string) {
    draftEngineVersion.value = next;
  }

  /**
   * Framework dropdown handler. When the picked framework is engine-coupled
   * (PHP frameworks → php, Python frameworks → python), snap the engine to
   * that framework's default via `defaultEngineForFramework`. Saves a second
   * dropdown pick for the common case (Laravel → PHP, Django → Python).
   * 'auto' leaves the engine alone (means "no framework preference").
   *
   * The cascading onEngineChanged call also resets the version to the new
   * engine's default — version strings don't carry across engines.
   */
  function onFrameworkChanged(next: Framework) {
    draftFramework.value = next;
    const defaultEngine = defaultEngineForFramework(next);
    if (defaultEngine && defaultEngine !== draftEngine.value) {
      onEngineChanged(defaultEngine);
    }
  }

  async function onSave() {
    if (busy.value || state.value.kind !== 'ready') return;
    const name = draftName.value;
    const framework = draftFramework.value;
    const branch = draftBranch.value;
    const repo = draftRepo.value;
    if (!name.trim()) {
      message.value = { kind: 'error', text: 'Name cannot be empty.' };
      return;
    }
    busy.value = true;
    message.value = null;
    try {
      // Server treats PATCH as idempotent; sending unchanged fields is fine.
      // Empty/undefined fields are skipped server-side, so the framework list
      // placeholder and branch default survive.
      //
      // Engine + engineVersion are always sent together: the server resolves
      // them as a pair (engine swap invalidates the previous version) and
      // validates the version against ENGINE_VERSIONS[engine].
      const updated = await api.updateProject(projectId, {
        name: name.trim(),
        framework: framework || undefined,
        engine: draftEngine.value,
        engineVersion: draftEngineVersion.value,
        branch: branch.trim() || undefined,
        repo: repo.trim() || undefined,
      });
      // Refresh draft state from server response so normalized values
      // (e.g., trimmed names, default branch) reflect in the inputs.
      draftName.value = updated.name;
      draftBranch.value = updated.gitSource.branch;
      draftFramework.value = updated.framework;
      draftRepo.value = updated.gitSource.repo;
      const updatedEngine: Engine = updated.engine ?? 'node';
      draftEngine.value = updatedEngine;
      draftEngineVersion.value = updated.engineVersion ?? DEFAULT_ENGINE_VERSION[updatedEngine];
      setCachedProject(updated);
      message.value = {
        kind: 'success',
        text: 'Saved. New deployments will use the updated config.',
      };
    } catch (err) {
      message.value = { kind: 'error', text: (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  async function onZipSelected(e: Event) {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    if (!file) {
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspection.value = null;
      return;
    }
    if (file.size > MAX_ZIP_BYTES) {
      zipMessage.value = {
        kind: 'error',
        text: `Zip is ${formatBytes(file.size)} — max is ${formatBytes(MAX_ZIP_BYTES)}.`,
      };
      el.value = '';
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspection.value = null;
      return;
    }
    zipMessage.value = null;
    zipFileName.value = file.name;
    zipInspecting.value = true;
    zipBytes.value = new ArrayBuffer(0);
    zipInspection.value = null;

    const bytes = await file.arrayBuffer();
    // Inspect for preview — name + script count. We don't offer to change them
    // here; the server preserves the existing picks when names match.
    let preview: { name: string; engine: string; scriptsCount: number } | null = null;
    try {
      const inspection = await inspectZip(bytes);
      const name =
        typeof inspection.packageJson?.['name'] === 'string'
          ? inspection.packageJson['name'].trim()
          : file.name.replace(/\.zip$/i, '');
      const scripts = inspection.packageJson?.['scripts'];
      const scriptsCount =
        scripts && typeof scripts === 'object' && !Array.isArray(scripts)
          ? Object.keys(scripts).length
          : 0;
      preview = { name, engine: '(unchanged)', scriptsCount };
    } catch (err) {
      console.warn('[Settings] zip inspection failed:', err);
      // Don't fail the whole upload — the server validates magic bytes + size
      // itself; client-side inspection is purely for the preview. If it
      // failed, we proceed with no preview and let the upload speak for itself.
    }

    zipInspection.value = preview;
    zipBytes.value = bytes;
    zipInspecting.value = false;
  }

  async function onReupload() {
    if (zipUploading.value) return;
    if (zipBytes.value.byteLength === 0) {
      zipMessage.value = { kind: 'error', text: 'Pick a zip file first.' };
      return;
    }
    zipUploading.value = true;
    zipMessage.value = null;
    try {
      const result = await api.reuploadProjectZip(projectId, zipBytes.value);
      zipMessage.value = {
        kind: 'success',
        text: `Uploaded. Deployment ${result.deployment.id.slice(0, 8)} is now ${result.deployment.status}.`,
      };
      // Clear the picker so the same file can be selected again if needed.
      zipBytes.value = new ArrayBuffer(0);
      zipFileName.value = '';
      zipInspection.value = null;
      // Refresh the uploaded-at timestamp on the page.
      if (state.value.kind === 'ready') {
        state.value = {
          ...state.value,
          zipUploadedAt: result.project.zipUploadedAt,
        };
      }
    } catch (err) {
      zipMessage.value = { kind: 'error', text: (err as Error).message };
    } finally {
      zipUploading.value = false;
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
          h2({ className: 'detail__heading' }, 'Project settings')
        ),
        p(
          { className: 'muted' },
          'Rename the project, change the default branch, switch framework, or point at a different repo. Provider cannot be changed — create a new project for that.'
        ),
        div(
          { className: 'settings' },
          div(
            { className: 'settings__row' },
            input({
              className: 'settings__input settings__input--name',
              type: 'text',
              placeholder: 'Project name',
              ...bindValue(draftName),
            }),
            // Framework dropdown — wrapped in reactive so programmatic
            // updates (initial load, save response) re-render the
            // <option selected> markers so the visible selection follows
            // state. Mirrors the engine select pattern below.
            reactive(draftFramework, (fw) =>
              select(
                {
                  id: 'settings-framework',
                  className: 'settings__input settings__input--framework',
                  onchange: (e: Event) => {
                    onFrameworkChanged((e.target as HTMLSelectElement).value as Framework);
                  },
                },
                ...FRAMEWORKS.map((opt) =>
                  option({ value: opt, selected: opt === fw }, opt)
                )
              )
            ),
            reactive(busy, (b) =>
              button(
                {
                  className: 'btn btn--primary',
                  onclick: onSave,
                  disabled: b,
                },
                b ? 'Saving…' : 'Save settings'
              )
            )
          ),
          div(
            { className: 'settings__row' },
            // Engine dropdown — wrapped in reactive so programmatic updates
            // (none here, but defensive) re-render the <option selected>
            // markers. Plain select would lose the visual selection on
            // re-render otherwise.
            reactive(draftEngine, (en) =>
              div(
                { className: 'settings__field' },
                label({ for: 'settings-engine', className: 'settings__field-label' }, 'Engine'),
                select(
                  {
                    id: 'settings-engine',
                    className: 'settings__input settings__input--engine',
                    onchange: (e: Event) => {
                      onEngineChanged((e.target as HTMLSelectElement).value as Engine);
                    },
                  },
                  ...ENGINES.map((opt) =>
                    option({ value: opt, selected: opt === en }, opt)
                  )
                )
              )
            ),
            // Version dropdown — options depend on engine, selection follows
            // draftEngineVersion. Flat reactive on a computed combines both
            // signals so we re-render on either change (avoiding the nested-
            // reactive subscription-drop quirk — see ProjectCreate.ts note).
            reactive(
              computed(
                [draftEngine, draftEngineVersion],
                (en, v) => ({ en, v })
              ),
              ({ en, v }) => {
                const versions = ENGINE_VERSIONS[en];
                // Defense in depth: if draft holds a stale version that's
                // not in the new engine's allowlist (e.g. mid-engine-swap
                // race), snap the displayed selection to the engine's
                // default rather than rendering an empty selection.
                const current = versions.includes(v)
                  ? v
                  : DEFAULT_ENGINE_VERSION[en];
                return div(
                  { className: 'settings__field' },
                  label(
                    { for: 'settings-engine-version', className: 'settings__field-label' },
                    'Engine version'
                  ),
                  select(
                    {
                      id: 'settings-engine-version',
                      className: 'settings__input settings__input--engine-version',
                      onchange: (e: Event) => {
                        onEngineVersionChanged((e.target as HTMLSelectElement).value);
                      },
                    },
                    ...versions.map((opt) =>
                      option({ value: opt, selected: opt === current }, opt)
                    )
                  )
                );
              }
            )
          ),
          div(
            { className: 'settings__row' },
            input({
              className: 'settings__input settings__input--repo',
              type: 'text',
              placeholder: 'owner/repo',
              ...bindValue(draftRepo),
            }),
            input({
              className: 'settings__input settings__input--branch',
              type: 'text',
              placeholder: 'branch',
              ...bindValue(draftBranch),
            })
          ),
          p(
            { className: 'muted' },
            `Provider stays fixed at ${s.provider}. Use Delete project (Overview tab) + Create to switch providers.`
          )
        ),
        reactive(message, (msg) =>
          msg
            ? p(
                { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                msg.text
              )
            : div()
        ),
        // ─── Re-upload zip section (zip-sourced projects only) ──────────────
        // Visible only when sourceKind='zip'. Renders a file picker that
        // inspects the chosen zip client-side (preview name + script count)
        // and an Upload button that POSTs the raw bytes to /reupload-zip.
        // Server-side the upload re-detects scripts + strip prefix, preserves
        // the user's prior script picks when names still match, and triggers
        // an immediate deployment.
        s.sourceKind === 'zip'
          ? div(
              { className: 'page__header page__header--compact', style: { marginTop: '32px' } },
              h2({ className: 'detail__heading' }, 'Re-upload zip')
            )
          : div(),
        s.sourceKind === 'zip'
          ? p(
              { className: 'muted' },
              'Push a fresh zip to deploy an updated snapshot of this project. The server re-detects scripts + layout and preserves your existing start/build picks when the script names still exist in the new package.json. A new deployment starts immediately after upload.'
            )
          : div(),
        s.sourceKind === 'zip'
          ? div(
              { className: 'settings' },
              s.zipUploadedAt
                ? p(
                    { className: 'muted' },
                    strong('Last upload: '),
                    new Date(s.zipUploadedAt).toLocaleString()
                  )
                : div(),
              div(
                { className: 'settings__row' },
                input({
                  type: 'file',
                  accept: '.zip,application/zip',
                  onchange: onZipSelected,
                  style: { flex: '1' },
                }),
                reactive(zipUploading, (uploading) =>
                  button(
                    {
                      className: 'btn btn--primary',
                      onclick: onReupload,
                      disabled:
                        uploading ||
                        zipInspecting.value ||
                        zipBytes.value.byteLength === 0,
                    },
                    uploading
                      ? 'Uploading…'
                      : zipInspecting.value
                        ? 'Inspecting…'
                        : 'Upload and deploy'
                  )
                )
              ),
              reactive(zipInspecting, (inspecting) =>
                inspecting ? p({ className: 'muted' }, 'Inspecting package.json…') : div()
              ),
              reactive(zipInspection, (preview) =>
                preview
                  ? div(
                      { className: 'muted' },
                      ul(
                        li(strong('Detected name: '), code(preview.name)),
                        li(strong('Scripts found: '), code(String(preview.scriptsCount))),
                        li(
                          'Engine + script picks preserved from prior deploy (server re-validates each name).'
                        )
                      )
                    )
                  : div()
              ),
              reactive(zipMessage, (msg) =>
                msg
                  ? p(
                      { className: msg.kind === 'error' ? 'form__error' : 'envvar__success' },
                      msg.text
                    )
                  : div()
              )
            )
          : div()
      );
    })
  );
}
