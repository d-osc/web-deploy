import { div, h1, h2, p, button, a, code } from '@elitjs/el';
import { reactive, createState } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { Project } from '@web-deploy/shared-types';
import { router } from '../../router.ts';
import { api } from '../../api/client.ts';
import { setCachedProject, clearCachedProject } from '../../state/project-cache.ts';

type OverviewState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; project: Project };

/**
 * Overview tab — read-only project details (ID, framework, source, branch,
 * created) plus the destructive "Delete project" action. Renaming lives on
 * the Settings tab; this view is for identity / "what is this thing" +
 * tearing it down.
 *
 * Lifted from ProjectDetail.ts lines 376–390 (delete handler) and 506–513
 * (detail block).
 */
export function OverviewPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<OverviewState>({ kind: 'loading' });
  const deleting = createState(false);

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const project = await api.getProject(projectId);
      setCachedProject(project);
      state.value = { kind: 'ready', project };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onDeleteProject() {
    const cur = state.value;
    if (cur.kind !== 'ready' || deleting.value) return;
    const msg =
      `Delete project "${cur.project.name}"?\n\n` +
      `This tears down ALL deployments, ingresses, custom-domain certificates, ` +
      `env-vars, and VCS tokens. Harbor images are kept. This cannot be undone.`;
    if (!window.confirm(msg)) return;
    deleting.value = true;
    try {
      await api.deleteProject(projectId);
      clearCachedProject(projectId);
      router.push('/projects');
    } catch (err) {
      window.alert(`Failed to delete project: ${(err as Error).message}`);
    } finally {
      deleting.value = false;
    }
  }

  reload();

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      const proj = s.project;
      return div(
        div(
          { className: 'page__header' },
          h1({ className: 'page__title' }, proj.name)
        ),
        div(
          { className: 'detail' },
          detailRow('ID', proj.id),
          detailRow('Framework', proj.framework),
          detailRow('Source', `${proj.gitSource.provider}/${proj.gitSource.repo || '—'}`),
          detailRow('Branch', proj.gitSource.branch),
          detailRow('Created', new Date(proj.createdAt).toLocaleString())
        ),
        // ─── Stable URL ──────────────────────────────────────────────────
        // Pinned per-project URL that follows the latest ready deployment.
        // 503 until the first deploy succeeds — we show it regardless so users
        // can copy/bookmark it before the first deploy.
        proj.stableUrl
          ? div(
              { className: 'detail__section' },
              div(
                { className: 'page__header page__header--compact' },
                h2({ className: 'detail__heading' }, 'Live URL')
              ),
              p(
                { className: 'muted' },
                'Stable URL for this project. Auto-routes to the latest successful deployment.'
              ),
              div(
                { className: 'detail__row' },
                div({ className: 'detail__label' }, 'URL'),
                div(
                  { className: 'detail__value' },
                  code(proj.stableUrl),
                  a(
                    {
                      href: proj.stableUrl,
                      target: '_blank',
                      rel: 'noopener noreferrer',
                      className: 'btn',
                      style: { marginLeft: '8px' },
                    },
                    'Open'
                  )
                )
              )
            )
          : div(),
        div(
          { className: 'detail__section' },
          div(
            { className: 'page__header page__header--compact' },
            h2({ className: 'detail__heading' }, 'Danger zone')
          ),
          p(
            { className: 'muted' },
            'Deleting tears down all deployments, ingresses, certificates, env-vars, and VCS tokens. Harbor images are retained.'
          ),
          reactive(deleting, (d) =>
            button(
              {
                className: 'btn envvar__remove',
                onclick: onDeleteProject,
                disabled: d,
              },
              d ? 'Deleting…' : 'Delete project'
            )
          )
        )
      );
    })
  );
}

function detailRow(label: string, value: string): VNode {
  return div(
    { className: 'detail__row' },
    div({ className: 'detail__label' }, label),
    div({ className: 'detail__value' }, value)
  );
}
