import {
  div,
  h1,
  h2,
  p,
  button,
  span,
  strong,
  select,
  option,
  input,
  table,
  thead,
  tbody,
  tr,
  th,
  td,
} from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { AuditEvent, Project } from '@web-deploy/shared-types';
import { api, ApiError } from '../api/client.ts';

/**
 * Actions grouped for badge coloring. Destructive/remove actions render in
 * red; create/add actions in green; mutations (update/role change) in blue;
 * auth/user management in yellow. Anything unmapped falls back to gray.
 */
const ACTION_TINT: Record<string, string> = {
  'project.delete': 'action-badge--destructive',
  'deployment.cancel': 'action-badge--destructive',
  'domain.remove': 'action-badge--destructive',
  'member.remove': 'action-badge--destructive',
  'pat.revoke': 'action-badge--destructive',
  'vcs_token.unset': 'action-badge--destructive',
  'notification.clear': 'action-badge--destructive',
  'user.deactivate': 'action-badge--destructive',
  'user.demote': 'action-badge--destructive',
  'project.create': 'action-badge--create',
  'deployment.create': 'action-badge--create',
  'deployment.rollback': 'action-badge--create',
  'deployment.retry': 'action-badge--create',
  'domain.add': 'action-badge--create',
  'member.invite': 'action-badge--create',
  'member.accept': 'action-badge--create',
  'pat.create': 'action-badge--create',
  'domain.verify': 'action-badge--create',
  'auth.claim_admin': 'action-badge--create',
  'user.promote': 'action-badge--create',
  'user.activate': 'action-badge--create',
};

function tint(action: string): string {
  return ACTION_TINT[action] ?? 'action-badge--muted';
}

interface FilterInputs {
  projectId: string;
  action: string;
  actor: string;
}

type AuditState =
  | { kind: 'loading'; filter: FilterInputs }
  | { kind: 'error'; message: string; filter: FilterInputs }
  | {
      kind: 'ready';
      events: AuditEvent[];
      nextCursor: string | null;
      filter: FilterInputs;
      loadingMore: boolean;
    };

export function AuditLogPage() {
  // Filter form state — edited by the user, applied on "Apply".
  const formProject = createState('');
  const formAction = createState('');
  const formActor = createState('');

  // Result state — drives the table render. Carries the active filter so the
  // "Load more" path can re-use it for subsequent fetches.
  const state = createState<AuditState>({
    kind: 'loading',
    filter: { projectId: '', action: '', actor: '' },
  });

  // Project list for the filter dropdown. Loaded once on mount so the user
  // can scope their view to a specific project. For non-admins the server
  // already returns only visible projects.
  const projects = createState<Project[]>([]);

  async function loadProjects() {
    try {
      projects.value = await api.listProjects();
    } catch (err) {
      // Non-fatal — the dropdown just stays empty.
      console.error('[audit-log] could not load projects:', err);
    }
  }

  async function fetchPage(
    filter: FilterInputs,
    cursor?: string
  ): Promise<{ events: AuditEvent[]; nextCursor: string | null }> {
    // The server filter uses actorUserId (uuid), but the form collects a
    // username. We don't have a username→id map client-side, so we leave
    // actor filtering to the action-substring + project filters for now.
    // (The CLI supports --actor by id; the dashboard UI intentionally keeps
    // it simple.)
    return api.listAuditEvents({
      projectId: filter.projectId || undefined,
      action: filter.action || undefined,
      limit: 50,
      cursor,
    });
  }

  async function applyFilter() {
    const filter: FilterInputs = {
      projectId: formProject.value,
      action: formAction.value,
      actor: formActor.value,
    };
    state.value = { kind: 'loading', filter };
    try {
      const page = await fetchPage(filter);
      state.value = {
        kind: 'ready',
        events: page.events,
        nextCursor: page.nextCursor,
        filter,
        loadingMore: false,
      };
    } catch (err) {
      state.value = {
        kind: 'error',
        message: err instanceof ApiError ? err.message : String(err),
        filter,
      };
    }
  }

  async function loadMore() {
    if (state.value.kind !== 'ready' || !state.value.nextCursor) return;
    const current = state.value;
    state.value = { ...current, loadingMore: true };
    try {
      const page = await fetchPage(current.filter, current.nextCursor ?? undefined);
      // Append — dedup by id in case of any boundary races.
      const seen = new Set(current.events.map((e) => e.id));
      const merged = [...current.events, ...page.events.filter((e) => !seen.has(e.id))];
      state.value = {
        kind: 'ready',
        events: merged,
        nextCursor: page.nextCursor,
        filter: current.filter,
        loadingMore: false,
      };
    } catch (err) {
      state.value = {
        ...current,
        loadingMore: false,
        // Surface as a transient inline message — keep the existing rows.
        error: err instanceof ApiError ? err.message : String(err),
      } as AuditState & { error?: string };
    }
  }

  // Initial load.
  loadProjects();
  applyFilter();

  return div(
    { className: 'container' },
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'Audit log'),
      p(
        { className: 'muted' },
        'Every meaningful mutation, captured with actor + timestamp + target. Admins see all events; others see their own activity and events on projects they can access.'
      )
    ),
    div(
      { className: 'audit-filters' },
      div(
        { className: 'form__field' },
        span({ className: 'audit-filters__label' }, 'Project'),
        reactive(projects, (list) =>
          select(
            {
              className: 'settings__input',
              value: formProject.value,
              onchange: (e: Event) => {
                formProject.value = (e.target as HTMLSelectElement).value;
              },
            },
            option({ value: '' }, 'All visible projects'),
            ...list.map((p) => option({ value: p.id }, p.name))
          )
        )
      ),
      div(
        { className: 'form__field' },
        span({ className: 'audit-filters__label' }, 'Action'),
        input({
          type: 'text',
          className: 'settings__input',
          placeholder: 'e.g. project. or deployment.create',
          value: formAction.value,
          oninput: (e: Event) => {
            formAction.value = (e.target as HTMLInputElement).value;
          },
        })
      ),
      div(
        { className: 'form__field' },
        span({ className: 'audit-filters__label' }, 'Actor'),
        input({
          type: 'text',
          className: 'settings__input',
          placeholder: 'filtering by username is not yet supported',
          disabled: true,
          value: formActor.value,
          oninput: (e: Event) => {
            formActor.value = (e.target as HTMLInputElement).value;
          },
        })
      ),
      div(
        { className: 'form__field audit-filters__apply' },
        button(
          {
            className: 'btn btn--primary',
            onclick: () => applyFilter(),
          },
          'Apply'
        )
      )
    ),
    reactive(state, (s) => {
      if (s.kind === 'loading') {
        return p({ className: 'muted' }, 'Loading…');
      }
      if (s.kind === 'error') {
        return p({ className: 'form__error' }, s.message);
      }
      if (s.events.length === 0) {
        return p(
          { className: 'muted' },
          'No events match the current filter.'
        );
      }
      return div(
        { className: 'panel' },
        table(
          { className: 'audit-table' },
          thead(
            tr(
              th('Time'),
              th('Actor'),
              th('Action'),
              th('Target'),
              th('Project'),
              th('IP')
            )
          ),
          tbody(
            ...s.events.map((e) =>
              tr(
                td({ className: 'audit-cell__time' }, fmtTime(e.timestamp)),
                td(
                  e.actorUsername
                    ? strong(e.actorUsername)
                    : span({ className: 'muted' }, 'system')
                ),
                td(
                  span(
                    { className: `action-badge ${tint(e.action)}` },
                    e.action
                  )
                ),
                td(formatTarget(e)),
                td(
                  e.projectId
                    ? reactive(projects, (list) => {
                        const p = list.find((x) => x.id === e.projectId);
                        return p
                          ? span(p.name)
                          : span({ className: 'muted' }, e.projectId!.slice(0, 8));
                      })
                    : span({ className: 'muted' }, '—')
                ),
                td(
                  { className: 'audit-cell__ip' },
                  e.ipAddress ?? span({ className: 'muted' }, '—')
                )
              )
            )
          )
        ),
        s.nextCursor
          ? div(
              { className: 'audit-loadmore' },
              button(
                {
                  className: 'btn',
                  disabled: s.loadingMore,
                  onclick: () => loadMore(),
                },
                s.loadingMore ? 'Loading…' : 'Load more'
              )
            )
          : span()
      );
    })
  );
}

/**
 * Render the "target" cell. We surface the most identifiable field from
 * metadata + the typed target fields. Falls back to targetResourceId when
 * nothing more specific is available.
 */
function formatTarget(e: AuditEvent): ReturnType<typeof span> | string {
  const md = e.metadata ?? {};
  // Action-specific niceties — these match the shape each route captures.
  if (typeof md.hostname === 'string') return span({ className: 'audit-target' }, md.hostname);
  if (typeof md.name === 'string') return span({ className: 'audit-target' }, md.name);
  if (Array.isArray(md.keys)) {
    return span(
      { className: 'audit-target' },
      `${(md.keys as { key: string }[]).length} var(s)`
    );
  }
  if (typeof md.inviteeUsername === 'string') {
    return span({ className: 'audit-target' }, `@${md.inviteeUsername}`);
  }
  if (typeof md.from === 'string' && typeof md.to === 'string') {
    return span({ className: 'audit-target' }, `${md.from} → ${md.to}`);
  }
  if (e.targetResourceId) {
    return span(
      { className: 'audit-target muted' },
      e.targetResourceId.slice(0, 8)
    );
  }
  return '—';
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
