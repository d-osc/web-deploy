import { div, h2, h3, p, button, input, strong, code, ul, li, a } from 'elit/el';
import { reactive, createState, bindValue } from 'elit/state';
import type { VNode } from 'elit';
import { api } from '../../api/client.ts';
import { setCachedProject } from '../../state/project-cache.ts';
import { inspectZip } from '../../utils/zip-inspect.ts';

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
      const updated = await api.updateProject(projectId, {
        name: name.trim(),
        framework: framework || undefined,
        branch: branch.trim() || undefined,
        repo: repo.trim() || undefined,
      });
      // Refresh draft state from server response so normalized values
      // (e.g., trimmed names, default branch) reflect in the inputs.
      draftName.value = updated.name;
      draftBranch.value = updated.gitSource.branch;
      draftFramework.value = updated.framework;
      draftRepo.value = updated.gitSource.repo;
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
            input({
              className: 'settings__input settings__input--framework',
              type: 'text',
              placeholder: 'static | next | vite | elit',
              list: 'framework-options',
              ...bindValue(draftFramework),
            }),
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
