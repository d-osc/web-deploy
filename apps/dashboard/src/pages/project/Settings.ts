import { div, h2, p, button, input } from 'elit/el';
import { reactive, createState } from 'elit/state';
import type { VNode } from 'elit';
import { api } from '../../api/client.ts';
import { setCachedProject } from '../../state/project-cache.ts';

type SettingsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; provider: string };

/**
 * Settings tab — rename project / change branch / switch framework / point at
 * a different repo (same provider). Provider is fixed; switching providers
 * requires delete + create.
 *
 * After a successful save, the cache is updated so the sidebar header repaints
 * with the new name on the next reactive tick.
 *
 * Lifted from ProjectDetail.ts lines 514–536 (settings section), 445–479
 * (onSaveSettings), and 924–989 (settingsCard).
 */
export function SettingsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<SettingsState>({ kind: 'loading' });
  const draft = createState({ name: '', branch: '', framework: '', repo: '' });
  const busy = createState(false);
  const message = createState<{ kind: 'error' | 'success'; text: string } | null>(null);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const project = await api.getProject(projectId);
      draft.value = {
        name: project.name,
        branch: project.gitSource.branch,
        framework: project.framework,
        repo: project.gitSource.repo,
      };
      state.value = { kind: 'ready', provider: project.gitSource.provider };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onSave() {
    if (busy.value || state.value.kind !== 'ready') return;
    const d = draft.value;
    if (!d.name.trim()) {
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
        name: d.name.trim(),
        framework: d.framework || undefined,
        branch: d.branch.trim() || undefined,
        repo: d.repo.trim() || undefined,
      });
      draft.value = {
        name: updated.name,
        branch: updated.gitSource.branch,
        framework: updated.framework,
        repo: updated.gitSource.repo,
      };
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
          reactive(draft, (d) =>
            div(
              { className: 'settings__row' },
              input({
                className: 'settings__input settings__input--name',
                type: 'text',
                value: d.name,
                placeholder: 'Project name',
                oninput: (e: Event) => {
                  draft.value = { ...draft.value, name: (e.target as HTMLInputElement).value };
                },
              }),
              input({
                className: 'settings__input settings__input--framework',
                type: 'text',
                value: d.framework,
                placeholder: 'static | next | vite | elit',
                list: 'framework-options',
                oninput: (e: Event) => {
                  draft.value = { ...draft.value, framework: (e.target as HTMLInputElement).value };
                },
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
            )
          ),
          reactive(draft, (d) =>
            div(
              { className: 'settings__row' },
              input({
                className: 'settings__input settings__input--repo',
                type: 'text',
                value: d.repo,
                placeholder: 'owner/repo',
                oninput: (e: Event) => {
                  draft.value = { ...draft.value, repo: (e.target as HTMLInputElement).value };
                },
              }),
              input({
                className: 'settings__input settings__input--branch',
                type: 'text',
                value: d.branch,
                placeholder: 'branch',
                oninput: (e: Event) => {
                  draft.value = { ...draft.value, branch: (e.target as HTMLInputElement).value };
                },
              })
            )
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
        )
      );
    })
  );
}
