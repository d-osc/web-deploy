import { div, h1, h2, p, button, span, input, select, option, optgroup, a, svgSvg, svgPath } from '@elitjs/el';
import { createState, reactive, computed } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import { router } from '../router.ts';
import { api } from '../api/client.ts';
import { timeAgo } from '../utils/time.ts';
import { FrameworkIcon, ProviderIcon, EmptyProjectsIcon } from '../components/ProjectIcons.ts';
import { FRAMEWORK_GROUPS } from '../frameworks.ts';
import type { Project, Deployment, DeploymentStatus } from '@web-deploy/shared-types';

/**
 * Projects list — Vercel/Render-style dashboard.
 *
 * Layout (top → bottom):
 *   1. Page header (title + New project button) — unchanged from before
 *   2. Stats strip — 4 cells: Total · Ready · Building · Failed
 *   3. Toolbar — search input + provider filter + framework filter
 *   4. Body — loading / error / empty / grid of project cards
 *
 * Cards render immediately with `Project` data only; the per-project
 * latest-deployment fetch runs in the background and fills in the status
 * dot + relative time as it resolves. Avoids blocking the whole grid on
 * the slowest project's deployments call. Acceptable N+1 for tens of
 * projects — if scale ever matters, the backend can grow a
 * `?include=latest-deployment` query without breaking the UI contract.
 *
 * The empty state has two flavors via the same surface:
 *   - No projects at all → "Connect a repo or upload a zip…" CTA
 *   - Filter/search matched nothing → "Try a different search or filter."
 * The copy picks based on whether any filter is active.
 */

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; projects: Project[] };

// Latest deployment per project. `undefined` = either not yet loaded or
// the project has no deployments. Stored separately from `state` so cards
// can render before this resolves.
type DeploymentMap = Record<string, Deployment | undefined>;

type ProviderFilter = 'all' | 'github' | 'gitlab' | 'bitbucket' | 'zip';
// FrameworkFilter is 'all' OR any of the ~90 Framework identifiers from
// the catalog. Kept as `string` (not the Framework union) because
// project.framework is typed `string` on the Project record and we match
// exactly — the catalog values are the source of truth for valid picks.
type FrameworkFilter = 'all' | string;

export function ProjectsPage() {
  const state = createState<ListState>({ kind: 'loading' });
  const latest = createState<DeploymentMap>({});
  const search = createState('');
  const providerFilter = createState<ProviderFilter>('all');
  const frameworkFilter = createState<FrameworkFilter>('all');

  async function reload() {
    state.value = { kind: 'loading' };
    try {
      const projects = await api.listProjects();
      state.value = { kind: 'ready', projects };
      // Fire-and-forget per-project latest deployment fetch. Cards already
      // rendered with project data; status dots + times fill in as this
      // resolves. Per-project errors are swallowed — the card just shows
      // an em dash for time and no status dot.
      const entries = await Promise.all(
        projects.map(async (p): Promise<[string, Deployment | undefined]> => {
          try {
            const deps = await api.listDeployments(p.id);
            const latestDep = deps
              .filter((d) => d.kind !== 'preview') // main branch only
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
            return [p.id, latestDep];
          } catch {
            return [p.id, undefined];
          }
        })
      );
      latest.value = Object.fromEntries(entries);
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  reload();

  // Derived: filtered project list. Recomputes when ANY of state, search,
  // providerFilter, frameworkFilter changes. computed() merges multiple
  // states into one — same pattern as Header.ts (the auth+route merge).
  const filtered = computed(
    [state, search, providerFilter, frameworkFilter],
    (s, q, prov, fw) => {
      if (s.kind !== 'ready') return [] as Project[];
      const needle = q.trim().toLowerCase();
      return s.projects.filter((p) => {
        if (
          needle &&
          !p.name.toLowerCase().includes(needle) &&
          !p.slug.toLowerCase().includes(needle)
        )
          return false;
        const pKind = p.sourceKind ?? 'git';
        if (prov !== 'all') {
          if (prov === 'zip') {
            if (pKind !== 'zip') return false;
          } else {
            if (pKind === 'zip' || p.gitSource.provider !== prov) return false;
          }
        }
        if (fw !== 'all') {
          // Exact match against the framework identifier. The catalog
          // values mirror the `Framework` union the control-plane stores,
          // so project.framework is already the right key.
          if (p.framework !== fw) return false;
        }
        return true;
      });
    }
  );

  // Derived: stats. Reflects ALL projects (not the filtered set) — stats
  // are portfolio state, search narrows the visual focus.
  const stats = computed([state, latest], (s, deps) => {
    const zero = { total: 0, ready: 0, building: 0, failed: 0 };
    if (s.kind !== 'ready') return zero;
    let ready = 0;
    let building = 0;
    let failed = 0;
    for (const p of s.projects) {
      const status = deps[p.id]?.status;
      if (status === 'ready') ready++;
      else if (status === 'building' || status === 'queued' || status === 'deploying') building++;
      else if (status === 'failed') failed++;
    }
    return { total: s.projects.length, ready, building, failed };
  });

  return div(
    { className: 'container' },
    // ─── Page header ────────────────────────────────────────────────────
    div(
      { className: 'page__header' },
      h1({ className: 'page__title' }, 'Projects'),
      button(
        { className: 'btn btn--primary', onclick: () => router.push('/projects/new') },
        'New project'
      )
    ),

    // ─── Stats strip ───────────────────────────────────────────────────
    // Reactive on stats; stable <div> root across renders.
    reactive(stats, (s) =>
      div(
        { className: 'projects__stats' },
        statCell('Total', s.total, 'var(--text)'),
        statCell('Ready', s.ready, 'var(--success)'),
        statCell('Building', s.building, 'var(--warning)'),
        statCell('Failed', s.failed, 'var(--danger)')
      )
    ),

    // ─── Toolbar ───────────────────────────────────────────────────────
    // Static (no reactive needed) — input/select events write straight to
    // state, and `filtered` recomputes via computed(). Uncontrolled value
    // is fine here because each keystroke triggers a state write.
    div(
      { className: 'projects__toolbar' },
      input({
        type: 'search',
        className: 'projects__search',
        placeholder: 'Search projects…',
        value: search.value,
        oninput: (e: Event) => {
          search.value = (e.target as HTMLInputElement).value;
        },
      }),
      select(
        {
          className: 'projects__filter',
          value: providerFilter.value,
          onchange: (e: Event) => {
            providerFilter.value = (e.target as HTMLSelectElement).value as ProviderFilter;
          },
        },
        option({ value: 'all' }, 'All providers'),
        option({ value: 'github' }, 'GitHub'),
        option({ value: 'gitlab' }, 'GitLab'),
        option({ value: 'bitbucket' }, 'Bitbucket'),
        option({ value: 'zip' }, 'Zip upload')
      ),
      select(
        {
          className: 'projects__filter',
          value: frameworkFilter.value,
          onchange: (e: Event) => {
            frameworkFilter.value = (e.target as HTMLSelectElement).value as FrameworkFilter;
          },
        },
        option({ value: 'all' }, 'All frameworks'),
        ...FRAMEWORK_GROUPS.map((group) =>
          optgroup(
            { label: group.label },
            ...group.frameworks.map((fw) => option({ value: fw.value }, fw.label))
          )
        )
      )
    ),

    // ─── Body — loading / error / empty / grid ─────────────────────────
    reactive(state, (s) => {
      if (s.kind === 'loading') {
        return div(p({ className: 'muted' }, 'Loading…'));
      }
      if (s.kind === 'error') {
        return div(p({ className: 'form__error' }, s.message));
      }
      // Wrap the empty-or-grid branch in a stable <div> root so the
      // reactive() root-tag lock quirk doesn't bite when swapping between
      // the two layouts (documented in Header.ts comments).
      return div(
        // Combine filtered list + deployment map into one derived state
        // so a single reactive() fires on EITHER change.
        reactive(
          computed([filtered, latest], (projList, deps) => ({ projList, deps })),
          ({ projList, deps }) => {
            if (projList.length === 0) {
              const hasFilter =
                search.value !== '' ||
                providerFilter.value !== 'all' ||
                frameworkFilter.value !== 'all';
              return div(
                { className: 'projects__empty' },
                EmptyProjectsIcon(),
                h2({ className: 'projects__empty-title' }, 'No projects found'),
                p(
                  { className: 'projects__empty-sub' },
                  hasFilter
                    ? 'Try a different search or filter.'
                    : 'Connect a repo or upload a zip to deploy your first app.'
                ),
                button(
                  { className: 'btn btn--primary', onclick: () => router.push('/projects/new') },
                  'New project →'
                )
              );
            }
            return div(
              { className: 'projects__grid' },
              ...projList.map((p) => ProjectCard({ project: p, deployment: deps[p.id] }))
            );
          }
        )
      );
    })
  );
}

// ─── Card + helpers ─────────────────────────────────────────────────────

function statCell(label: string, value: number, color: string): VNode {
  return div(
    { className: 'projects__stats-cell' },
    span({ className: 'projects__stats-value', style: { color } }, String(value)),
    span({ className: 'projects__stats-label' }, label)
  );
}

function ProjectCard({ project, deployment }: { project: Project; deployment?: Deployment }): VNode {
  const status = deployment?.status;
  const repoLabel =
    project.sourceKind === 'zip'
      ? 'Zip upload'
      : `${project.gitSource.provider}/${project.gitSource.repo || '—'}`;
  const domainCount = project.customDomains?.length ?? 0;

  return div(
    {
      className: 'project-card',
      onclick: () => router.push(`/projects/${project.id}`),
    },
    // ─── Header: framework icon tile + name + status dot ───────────────
    div(
      { className: 'project-card__header' },
      div({ className: 'project-card__icon' }, FrameworkIcon({ framework: project.framework })),
      span({ className: 'project-card__name' }, project.name),
      status ? StatusDot({ status }) : span({ className: 'project-card__status--pending' })
    ),
    // ─── Stable URL pill (clickable; stops propagation so card click doesn't fire) ──
    project.stableUrl
      ? a(
          {
            className: 'project-card__url',
            href: project.stableUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            onclick: (e: Event) => e.stopPropagation(),
          },
          ExternalLinkIcon(),
          span({ className: 'project-card__url-text' }, prettyUrl(project.stableUrl))
        )
      : span({ className: 'project-card__url project-card__url--pending' }, '—'),
    // ─── Meta: provider/repo + relative time ───────────────────────────
    div(
      { className: 'project-card__meta' },
      span(
        { className: 'project-card__source' },
        ProviderIcon({
          provider: project.sourceKind === 'zip' ? 'zip' : project.gitSource.provider,
        }),
        span(repoLabel)
      ),
      deployment
        ? span({ className: 'project-card__time' }, timeAgo(deployment.createdAt))
        : span({ className: 'project-card__time project-card__time--pending' }, '—')
    ),
    // ─── Footer: domain count badge (only if > 0) ──────────────────────
    // Footer wraps in a stable <div> root even when empty so card height
    // doesn't jump when the badge appears/disappears.
    domainCount > 0
      ? div(
          { className: 'project-card__footer' },
          span(
            { className: 'project-card__domain-count' },
            `${domainCount} domain${domainCount === 1 ? '' : 's'}`
          )
        )
      : div({ className: 'project-card__footer project-card__footer--empty' })
  );
}

function StatusDot({ status }: { status: DeploymentStatus }): VNode {
  const color =
    status === 'ready' ? 'var(--success)'
    : status === 'failed' ? 'var(--danger)'
    : status === 'destroyed' ? 'var(--text-subtle)'
    : /* queued/building/deploying */ 'var(--warning)';
  const label = status.charAt(0).toUpperCase() + status.slice(1);
  // CSS custom property on the parent lets .project-card__status-dot
  // (which can't read the JS color) pick it up via var(--dot-color).
  return span(
    {
      className: 'project-card__status',
      title: label,
      style: { '--dot-color': color } as unknown as Record<string, string>,
    },
    span({ className: 'project-card__status-dot' }),
    span({ className: 'project-card__status-label' }, label)
  );
}

function prettyUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function ExternalLinkIcon(): VNode {
  return svgSvg(
    {
      width: 12,
      height: 12,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }),
    svgPath({ d: 'M15 3h6v6' }),
    svgPath({ d: 'M10 14L21 3' })
  );
}
