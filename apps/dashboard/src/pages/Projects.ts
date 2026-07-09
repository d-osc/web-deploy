import { div, h1, p, button } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import { router } from '../router.ts';
import { api } from '../api/client.ts';
import type { Project } from '@web-deploy/shared-types';

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; projects: Project[] };

export function ProjectsPage() {
  const state = createState<ListState>({ kind: 'loading' });

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const projects = await api.listProjects();
      state.value = { kind: 'ready', projects };
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  reload();

  return div(
    { className: 'container' },
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'Projects'),
      button(
        { className: 'btn btn--primary', onclick: () => router.push('/projects/new') },
        'New project'
      )
    ),
    reactive(state, (s) => {
      if (s.kind === 'loading') {
        return div(p({ className: 'muted' }, 'Loading...'));
      }
      if (s.kind === 'error') {
        return div(p({ className: 'form__error' }, s.message));
      }
      if (s.projects.length === 0) {
        return div(p({ className: 'muted' }, 'No projects yet. Create your first one.'));
      }
      return div(
        { className: 'project-list' },
        ...s.projects.map((proj) =>
          div(
            {
              className: 'project-card',
              onclick: () => router.push(`/projects/${proj.id}`),
            },
            div({ className: 'project-card__name' }, proj.name),
            div(
              { className: 'project-card__meta' },
              `${proj.framework} · ${proj.gitSource.provider}/${proj.gitSource.repo || '—'}`
            )
          )
        )
      );
    })
  );
}
