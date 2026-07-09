import { div, h1, h2, p, button, a, code, span, svgSvg, svgPath, svgPolyline, svgLine, svgCircle, svgRect } from '@elitjs/el';
import { reactive, createState, computed } from '@elitjs/state';
import { routerLink } from '@elitjs/router';
import type { VNode, State } from '@elitjs/core';
import type { Project, Deployment, DeploymentStatus, CustomDomain } from '@web-deploy/shared-types';
import { router } from '../../router.ts';
import { api } from '../../api/client.ts';
import { setCachedProject, clearCachedProject } from '../../state/project-cache.ts';
import { timeAgo } from '../../utils/time.ts';
import { FrameworkIcon, ProviderIcon } from '../../components/ProjectIcons.ts';

type OverviewState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; project: Project };

type DepsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; deployments: Deployment[] };

const ACTIVE_STATUSES: ReadonlySet<DeploymentStatus> = new Set([
  'queued',
  'building',
  'deploying',
]);

/**
 * Overview tab — the "home page" of a project. Identity, current state,
 * recent activity, and a polished entry point to the other tabs.
 *
 * Layout (top → bottom):
 *   1. Hero — framework icon tile, name, provider/repo subtitle, status
 *      pill, stable-URL pill (+ copy), quick actions (Visit, Redeploy,
 *      Logs). One glance tells you what this project is + whether it's
 *      healthy + how to leave.
 *   2. Quick info grid — icon cards (Framework, Engine, Source, Branch,
 *      Created). Pretty index of the immutable identity fields.
 *   3. Recent deployments preview — 3 latest main-branch deploys with
 *      status, commit, sha, time. "View all" → Deployments tab.
 *   4. Custom domains — domains with status badges, or empty state.
 *   5. Danger zone — destructive delete action (kept subtle).
 *
 * Project + deployments live in SEPARATE states (they resolve at
 * different speeds); combined via computed() so a single reactive()
 * body fires on either change. Same pattern as Header.ts / Projects.ts
 * (Elit's reactive() accepts one state — see reference_elit_reactive_quirk).
 */
export function OverviewPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<OverviewState>({ kind: 'loading' });
  const deps = createState<DepsState>({ kind: 'loading' });
  const deleting = createState(false);
  const deploying = createState(false);
  const copied = createState(false);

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

  async function reloadDeployments() {
    try {
      const list = await api.listDeployments(projectId);
      // Newest first — backend usually returns sorted, but be defensive.
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      deps.value = { kind: 'ready', deployments: list };
    } catch (err) {
      deps.value = { kind: 'error', message: (err as Error).message };
    }
  }

  async function onRedeploy() {
    if (deploying.value) return;
    deploying.value = true;
    try {
      await api.createDeployment(projectId);
      await reloadDeployments();
    } catch (err) {
      window.alert(`Failed to start deployment: ${(err as Error).message}`);
    } finally {
      deploying.value = false;
    }
  }

  async function onCopyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      copied.value = true;
      // Brief confirmation; flips back so the icon returns to "copy".
      setTimeout(() => {
        copied.value = false;
      }, 1500);
    } catch {
      // clipboard may be denied in non-secure contexts — silently ignore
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
  reloadDeployments();

  // Merge project + deployments into one derived state so the body
  // reactive() can render from either without nested reactives.
  const combined = computed([state, deps], (s, d) => ({ s, d }));

  return div(
    reactive(combined, ({ s }) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      const proj = s.project;

      return div(
        // ─── Hero ─────────────────────────────────────────────────────
        ProjectHero({
          project: proj,
          depsState: deps,
          deploying,
          copied,
          onRedeploy,
          onCopyUrl,
        }),

        // ─── Quick info grid ──────────────────────────────────────────
        QuickInfoGrid({ project: proj }),

        // ─── Recent deployments preview ───────────────────────────────
        reactive(deps, (d) =>
          RecentDeploymentsPreview({ state: d, projectId }),
        ),

        // ─── Custom domains ───────────────────────────────────────────
        CustomDomainsList({ project: proj }),

        // ─── Danger zone ──────────────────────────────────────────────
        div(
          { className: 'project-section project-danger' },
          div(
            { className: 'project-section__head' },
            h2({ className: 'project-section__title' }, 'Danger zone'),
          ),
          p(
            { className: 'project-section__sub' },
            'Deleting tears down all deployments, ingresses, certificates, env-vars, and VCS tokens. Harbor images are retained.',
          ),
          reactive(deleting, (d) =>
            button(
              {
                className: 'btn btn--danger',
                onclick: onDeleteProject,
                disabled: d,
              },
              d ? 'Deleting…' : 'Delete project',
            ),
          ),
        ),
      );
    }),
  );
}

// ─── Hero ────────────────────────────────────────────────────────────────

function ProjectHero(props: {
  project: Project;
  depsState: State<DepsState>;
  deploying: State<boolean>;
  copied: State<boolean>;
  onRedeploy: () => void;
  onCopyUrl: (url: string) => void;
}): VNode {
  const { project, depsState, deploying, copied, onRedeploy, onCopyUrl } = props;
  const repoLabel =
    project.sourceKind === 'zip'
      ? 'Zip upload'
      : `${project.gitSource.provider}/${project.gitSource.repo || '—'}`;
  const branchLabel = project.sourceKind === 'zip' ? '' : project.gitSource.branch;

  return div(
    { className: 'project-hero' },
    // ─── Top: icon + identity + status pill ────────────────────────
    div(
      { className: 'project-hero__top' },
      div(
        { className: 'project-hero__icon' },
        FrameworkIcon({ framework: project.framework, size: 28 }),
      ),
      div(
        { className: 'project-hero__id' },
        h1({ className: 'project-hero__name' }, project.name),
        div(
          { className: 'project-hero__subtitle' },
          ProviderIcon({
            provider: project.sourceKind === 'zip' ? 'zip' : project.gitSource.provider,
          }),
          span(repoLabel),
          branchLabel
            ? span({ className: 'project-hero__branch' }, BranchIcon(14), span(branchLabel))
            : span(),
        ),
      ),
      // Status pill reflects the latest main-branch deployment. Reactive
      // on deps only — small, isolated corner of the hero so the rest of
      // the hero doesn't re-render when deployments resolve.
      reactive(depsState, (d) => {
        if (d.kind !== 'ready' || d.deployments.length === 0) {
          return span({ className: 'project-hero__status--none' }, '—');
        }
        const latestMain = d.deployments.find((x) => x.kind !== 'preview');
        if (!latestMain) return span({ className: 'project-hero__status--none' }, 'No deploys yet');
        return span({ className: `status status--${latestMain.status}` }, latestMain.status);
      }),
    ),

    // ─── Stable URL pill + copy button ────────────────────────────
    project.stableUrl
      ? (() => {
          // Capture into a const so the inner closure sees `string`, not
          // `string | undefined` — TS can't carry the narrowing through.
          const url = project.stableUrl as string;
          return div(
            { className: 'project-hero__url-row' },
            a(
              {
                className: 'project-hero__url',
                href: url,
                target: '_blank',
                rel: 'noopener noreferrer',
              },
              ExternalLinkIcon(14),
              span({ className: 'project-hero__url-text' }, prettyUrl(url)),
            ),
            reactive(copied, (c) =>
              button(
                {
                  className: 'btn btn--sm project-hero__copy' +
                    (c ? ' project-hero__copy--done' : ''),
                  onclick: () => onCopyUrl(url),
                  title: c ? 'Copied!' : 'Copy URL',
                },
                c ? CheckIcon(14) : CopyIcon(14),
                span(c ? 'Copied' : 'Copy'),
              ),
            ),
          );
        })()
      : div(
          { className: 'project-hero__url-row' },
          span({ className: 'project-hero__url project-hero__url--pending' }, 'No stable URL yet'),
        ),

    // ─── Quick actions ────────────────────────────────────────────
    div(
      { className: 'project-hero__actions' },
      project.stableUrl
        ? a(
            {
              className: 'btn btn--primary',
              href: project.stableUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
            },
            span('Visit URL'),
            ExternalLinkIcon(14),
          )
        : span(),
      reactive(deploying, (d) =>
        button(
          {
            className: 'btn',
            onclick: onRedeploy,
            disabled: d,
          },
          RefreshIcon(14),
          span(d ? 'Deploying…' : 'Redeploy'),
        ),
      ),
      button(
        {
          className: 'btn',
          onclick: () => router.push(`/projects/${project.id}/deployments`),
        },
        TerminalIcon(14),
        span('View Logs'),
      ),
    ),
  );
}

// ─── Quick info grid ─────────────────────────────────────────────────────

function QuickInfoGrid({ project }: { project: Project }): VNode {
  const created = new Date(project.createdAt);
  const createdLabel = created.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const engineLabel = project.engine
    ? `${project.engine}${project.engineVersion ? ' ' + project.engineVersion : ''}`
    : 'node (default)';

  const cards: { icon: VNode; label: string; value: string }[] = [
    { icon: CubeIcon(16), label: 'Framework', value: project.framework },
    { icon: GearIcon(16), label: 'Engine', value: engineLabel },
    {
      icon: project.sourceKind === 'zip' ? ZipIcon(16) : SourceIcon(16),
      label: 'Source',
      value:
        project.sourceKind === 'zip'
          ? 'Zip upload'
          : `${project.gitSource.provider}/${project.gitSource.repo || '—'}`,
    },
    {
      icon: BranchIcon(16),
      label: 'Branch',
      value: project.sourceKind === 'zip' ? '—' : project.gitSource.branch,
    },
    { icon: CalendarIcon(16), label: 'Created', value: createdLabel },
  ];

  return div(
    { className: 'project-info-grid' },
    ...cards.map((c) =>
      div(
        { className: 'project-info-card' },
        div({ className: 'project-info-card__icon' }, c.icon),
        div(
          { className: 'project-info-card__body' },
          span({ className: 'project-info-card__label' }, c.label),
          span({ className: 'project-info-card__value' }, c.value),
        ),
      ),
    ),
  );
}

// ─── Recent deployments preview ──────────────────────────────────────────

function RecentDeploymentsPreview(props: {
  state: DepsState;
  projectId: string;
}): VNode {
  const { state, projectId } = props;
  if (state.kind === 'loading') {
    return section('Recent deployments', p({ className: 'muted' }, 'Loading…'));
  }
  if (state.kind === 'error') {
    return section('Recent deployments', p({ className: 'form__error' }, state.message));
  }
  // Latest 3 main-branch deploys only — preview deploys live in the
  // Preview Deploys tab; the hero status pill also ignores them so the
  // two stay consistent.
  const main = state.deployments.filter((d) => d.kind !== 'preview').slice(0, 3);
  if (main.length === 0) {
    return section(
      'Recent deployments',
      p(
        { className: 'project-section__empty' },
        'No deployments yet. Trigger your first deploy with Redeploy in the hero above.',
      ),
    );
  }

  return div(
    { className: 'project-section' },
    div(
      { className: 'project-section__head' },
      h2({ className: 'project-section__title' }, 'Recent deployments'),
      a(
        {
          className: 'project-section__link',
          href: `#/projects/${projectId}/deployments`,
          onclick: (e: Event) => {
            e.preventDefault();
            router.push(`/projects/${projectId}/deployments`);
          },
        },
        span('View all'),
        ArrowRightIcon(12),
      ),
    ),
    div(
      { className: 'project-dep-list' },
      ...main.map((d) => DeploymentRow({ deployment: d, projectId })),
    ),
  );
}

function DeploymentRow(props: { deployment: Deployment; projectId: string }): VNode {
  const { deployment, projectId } = props;
  const status = deployment.status;
  const color =
    status === 'ready' ? 'var(--success)'
    : status === 'failed' ? 'var(--danger)'
    : status === 'destroyed' ? 'var(--text-subtle)'
    : 'var(--warning)';
  const sha = deployment.source.sha ? deployment.source.sha.slice(0, 7) : '—';
  const msg = deployment.source.commitMessage || '(no commit message)';
  const isActive = ACTIVE_STATUSES.has(status);

  return routerLink(
    router,
    {
      className: 'project-dep-row',
      to: `/projects/${projectId}/deployments/${deployment.id}/logs`,
    },
    span({
      className: 'project-dep-row__dot',
      style: { '--dot-color': color } as unknown as Record<string, string>,
    }),
    isActive ? span({ className: 'project-dep-row__spinner', 'aria-hidden': 'true' }) : span(),
    span({ className: 'project-dep-row__msg' }, msg),
    code({ className: 'project-dep-row__sha' }, sha),
    span({ className: 'project-dep-row__time' }, timeAgo(deployment.createdAt)),
    ArrowRightIcon(14),
  );
}

// ─── Custom domains ──────────────────────────────────────────────────────

function CustomDomainsList({ project }: { project: Project }): VNode {
  const domains: CustomDomain[] = project.customDomains ?? [];

  if (domains.length === 0) {
    return section(
      'Custom domains',
      p(
        { className: 'project-section__empty' },
        'No custom domains yet. Add one from Settings.',
      ),
    );
  }

  return div(
    { className: 'project-section' },
    div(
      { className: 'project-section__head' },
      h2({ className: 'project-section__title' }, 'Custom domains'),
    ),
    div(
      { className: 'project-domain-list' },
      ...domains.map((d) => DomainRow({ domain: d })),
    ),
  );
}

function DomainRow({ domain }: { domain: CustomDomain }): VNode {
  const statusClass =
    domain.status === 'active' ? 'domain__status--verified'
    : domain.status === 'failed' ? 'domain__status--failed'
    : 'domain__status--pending';
  const statusLabel = domain.status.charAt(0).toUpperCase() + domain.status.slice(1);

  return div(
    { className: 'project-domain-row' },
    span({ className: 'project-domain-row__host' }, domain.hostname),
    span({ className: `domain__status ${statusClass}` }, statusLabel),
    domain.lastError
      ? span({ className: 'project-domain-row__error', title: domain.lastError }, domain.lastError)
      : span(),
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function section(title: string, ...children: VNode[]): VNode {
  return div(
    { className: 'project-section' },
    div(
      { className: 'project-section__head' },
      h2({ className: 'project-section__title' }, title),
    ),
    ...children,
  );
}

function prettyUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// ─── Inline icons (small, currentColor) ──────────────────────────────────
// Kept here rather than in ProjectIcons.ts because they're specific to this
// page's actions. All use currentColor so themes cascade.

function ExternalLinkIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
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
    svgPath({ d: 'M10 14L21 3' }),
  );
}

function RefreshIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M23 4v6h-6' }),
    svgPath({ d: 'M1 20v-6h6' }),
    svgPath({ d: 'M3.51 9a9 9 0 0 1 14.85-3.36L23 10' }),
    svgPath({ d: 'M20.49 15a9 9 0 0 1-14.85 3.36L1 14' }),
  );
}

function TerminalIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPolyline({ points: '4 17 10 11 4 5' }),
    svgLine({ x1: 12, y1: 19, x2: 20, y2: 19 }),
  );
}

function CopyIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgRect({ x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 }),
    svgPath({ d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }),
  );
}

function CheckIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 3,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M20 6L9 17l-5-5' }),
  );
}

function ArrowRightIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgLine({ x1: 5, y1: 12, x2: 19, y2: 12 }),
    svgPolyline({ points: '12 5 19 12 12 19' }),
  );
}

function BranchIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgLine({ x1: 6, y1: 3, x2: 6, y2: 15 }),
    svgCircle({ cx: 18, cy: 6, r: 3 }),
    svgCircle({ cx: 6, cy: 18, r: 3 }),
    svgPath({ d: 'M18 9a9 9 0 0 1-9 9' }),
  );
}

function CubeIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' }),
    svgPolyline({ points: '3.27,6.96 12,12.01 20.73,6.96' }),
    svgLine({ x1: 12, y1: 22.08, x2: 12, y2: 12 }),
  );
}

function GearIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M12 2v3' }),
    svgPath({ d: 'M12 19v3' }),
    svgPath({ d: 'M4.93 4.93l2.12 2.12' }),
    svgPath({ d: 'M16.95 16.95l2.12 2.12' }),
    svgPath({ d: 'M2 12h3' }),
    svgPath({ d: 'M19 12h3' }),
    svgPath({ d: 'M4.93 19.07l2.12-2.12' }),
    svgPath({ d: 'M16.95 7.05l2.12-2.12' }),
    svgCircle({ cx: 12, cy: 12, r: 4 }),
  );
}

function SourceIcon(size: number): VNode {
  // git-repo icon — folder-ish with a branch inside
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }),
  );
}

function ZipIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M21 8v13H3V8' }),
    svgPath({ d: 'M1 3h22v5H1z' }),
    svgPath({ d: 'M10 12h4' }),
  );
}

function CalendarIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgRect({ x: 3, y: 4, width: 18, height: 18, rx: 2, ry: 2 }),
    svgLine({ x1: 3, y1: 9, x2: 21, y2: 9 }),
    svgLine({ x1: 8, y1: 2, x2: 8, y2: 6 }),
    svgLine({ x1: 16, y1: 2, x2: 16, y2: 6 }),
  );
}
