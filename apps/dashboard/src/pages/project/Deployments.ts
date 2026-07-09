import { div, p, button, a, span, code, svgSvg, svgPath } from '@elitjs/el';
import { reactive, createState } from '@elitjs/state';
import { routerLink } from '@elitjs/router';
import type { VNode } from '@elitjs/core';
import type { Deployment, DeploymentStatus } from '@web-deploy/shared-types';
import { router } from '../../router.ts';
import { api } from '../../api/client.ts';
import { timeAgo } from '../../utils/time.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';

type DeploymentsState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; deployments: Deployment[] };

const ACTIVE_STATUSES: ReadonlySet<DeploymentStatus> = new Set([
  'queued',
  'building',
  'deploying',
]);

/**
 * Deployments tab — Deploy button + history list. Auto-polls every 4s while
 * any deployment is queued/building/deploying.
 *
 * Redesign: reuses the `.project-dep-list` / `.project-dep-row` patterns
 * established by Overview's "Recent deployments" section. Each row is a
 * single-line clickable item with status dot, commit message, sha, time,
 * and contextual action buttons (Cancel / Retry / Rollback / Delete).
 *
 * All polling + handlers preserved verbatim.
 */
export function DeploymentsPage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<DeploymentsState>({ kind: 'loading' });
  let pollHandle: ReturnType<typeof setInterval> | null = null;

  async function reload(silent = false) {
    if (!silent) state.value = { kind: 'loading' };
    try {
      const deployments = await api.listDeployments(projectId);
      state.value = { kind: 'ready', deployments };
      maybeStartPolling();
    } catch (err) {
      state.value = { kind: 'error', message: (err as Error).message };
    }
  }

  function maybeStartPolling() {
    const current = state.value;
    if (current.kind !== 'ready') return;
    const hasActive = current.deployments.some((d) => ACTIVE_STATUSES.has(d.status));
    if (hasActive && pollHandle === null) {
      pollHandle = setInterval(() => reload(true), 4000);
    } else if (!hasActive && pollHandle !== null) {
      clearInterval(pollHandle);
      pollHandle = null;
    }
  }

  async function onDeploy() {
    try {
      await api.createDeployment(projectId);
      await reload(true);
    } catch (err) {
      window.alert(`Failed to start deployment: ${(err as Error).message}`);
    }
  }

  async function onRollback(depId: string) {
    if (
      !window.confirm(
        'Rollback to this deployment? A new deployment will be created using the same image, with no rebuild.',
      )
    )
      return;
    try {
      await api.rollbackDeployment(projectId, depId);
      await reload(true);
    } catch (err) {
      window.alert(`Rollback failed: ${(err as Error).message}`);
    }
  }

  async function onCancel(depId: string) {
    if (
      !window.confirm(
        'Cancel this deployment? Its build job and any partial k8s resources will be torn down.',
      )
    )
      return;
    try {
      await api.cancelDeployment(depId);
      await reload(true);
    } catch (err) {
      window.alert(`Cancel failed: ${(err as Error).message}`);
    }
  }

  async function onRetry(depId: string) {
    if (
      !window.confirm(
        'Retry this deployment? A new deployment will be created from the same source.',
      )
    )
      return;
    try {
      await api.retryDeployment(projectId, depId);
      await reload(true);
    } catch (err) {
      window.alert(`Retry failed: ${(err as Error).message}`);
    }
  }

  async function onDelete(depId: string, status: DeploymentStatus) {
    const msg =
      status === 'ready'
        ? 'Permanently delete this deployment?\n\n' +
          'Its k8s workload, build job, image tag, and DB record will all be removed. ' +
          'If this is the currently-active main deploy, the stable URL will return 503 ' +
          'until you Deploy again or Rollback to an older one.'
        : 'Permanently delete this deployment?\n\n' +
          'Its build job, image tag, and DB record will be removed. This cannot be undone.';
    if (!window.confirm(msg)) return;
    try {
      await api.deleteDeployment(projectId, depId);
      await reload(true);
    } catch (err) {
      window.alert(`Delete failed: ${(err as Error).message}`);
    }
  }

  reload();

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') return p({ className: 'muted' }, 'Loading…');
      if (s.kind === 'error') return p({ className: 'form__error' }, s.message);
      const count = s.deployments.length;
      return div(
        PageHeader({
          icon: RocketIcon(18),
          title: 'Deployments',
          subtitle: `${count} deployment${count === 1 ? '' : 's'} · auto-refreshes while builds run`,
          actions: [
            button(
              { className: 'btn btn--primary', onclick: onDeploy },
              RocketIcon(14),
              'Deploy',
            ),
          ],
        }),
        count === 0
          ? Section(
              { title: 'Recent' },
              div(
                {
                  className: 'projects__empty',
                  style: { padding: '40px 20px', marginBottom: '0' },
                },
                div(
                  { className: 'muted', style: { fontSize: '14px' } },
                  'No deployments yet.',
                ),
                button(
                  { className: 'btn btn--primary', onclick: onDeploy },
                  'Deploy now →',
                ),
              ),
            )
          : Section(
              {
                title: 'Recent',
                subtitle: `${count} total. Click any row to open its build log.`,
              },
              div(
                { className: 'project-dep-list' },
                ...s.deployments.map((d) =>
                  DeploymentRow({
                    deployment: d,
                    projectId,
                    onRollback: () => onRollback(d.id),
                    onCancel: () => onCancel(d.id),
                    onRetry: () => onRetry(d.id),
                    onDelete: () => onDelete(d.id, d.status),
                  }),
                ),
              ),
            ),
      );
    }),
  );
}

function DeploymentRow(props: {
  deployment: Deployment;
  projectId: string;
  onRollback: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onDelete: () => void;
}): VNode {
  const { deployment: d, projectId, onRollback, onCancel, onRetry, onDelete } = props;
  const isPreview = d.kind === 'preview';
  const inflight = ACTIVE_STATUSES.has(d.status);
  const dotColor =
    d.status === 'ready' ? 'var(--success)'
    : d.status === 'failed' ? 'var(--danger)'
    : d.status === 'destroyed' ? 'var(--text-subtle)'
    : 'var(--warning)';

  const hasGitCommit =
    !!d.source.commitMessage ||
    (!!d.source.sha && !d.source.sha.startsWith('zip-') && d.source.sha !== 'HEAD');

  const message = isPreview && d.prTitle
    ? truncate(d.prTitle, 60)
    : d.source.commitMessage
      ? truncate(d.source.commitMessage, 80)
      : isPreview
        ? `PR #${d.prNumber}`
        : d.framework;

  return routerLink(
    router,
    {
      className: 'project-dep-row',
      to: `/projects/${projectId}/deployments/${d.id}/logs`,
      style: { '--dot-color': dotColor } as unknown as Record<string, string>,
    },
    inflight
      ? span({ className: 'project-dep-row__spinner' })
      : span({ className: 'project-dep-row__dot' }),
    isPreview
      ? span(
          {
            className: 'project-dep-row__sha',
            style: { background: 'var(--accent-soft)', color: 'var(--accent)', border: 'none' },
          },
          `PR #${d.prNumber}`,
        )
      : null,
    span({ className: 'project-dep-row__msg' }, message),
    hasGitCommit
      ? code({ className: 'project-dep-row__sha' }, d.source.sha.slice(0, 7))
      : null,
    span({ className: 'project-dep-row__time' }, timeAgo(d.createdAt)),
    div(
      { className: 'project-dep-row__actions', style: { display: 'flex', gap: '4px', flexShrink: '0' } },
      inflight
        ? button(
            {
              className: 'btn btn--ghost btn--sm',
              onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); onCancel(); },
              title: 'Cancel this deployment',
            },
            'Cancel',
          )
        : null,
      d.status === 'failed'
        ? button(
            {
              className: 'btn btn--ghost btn--sm',
              onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); onRetry(); },
              title: 'Retry from the same source',
            },
            'Retry',
          )
        : null,
      d.status === 'ready' && !isPreview
        ? button(
            {
              className: 'btn btn--ghost btn--sm',
              onclick: (e: Event) => { e.preventDefault(); e.stopPropagation(); onRollback(); },
              title: 'Rollback to this deployment',
            },
            'Rollback',
          )
        : null,
      d.url && d.status === 'ready'
        ? a(
            {
              className: 'btn btn--ghost btn--sm',
              href: d.url,
              target: '_blank',
              rel: 'noopener noreferrer',
              onclick: (e: Event) => e.stopPropagation(),
              title: 'Open deployment',
            },
            'Visit',
          )
        : null,
      button(
        {
          className: 'btn btn--ghost btn--sm',
          onclick: (e: Event) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete();
          },
          title: 'Permanently delete this deployment',
        },
        TrashIcon(14),
      ),
    ),
  );
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

// ─── Inline icons ────────────────────────────────────────────────────────

function RocketIcon(size: number): VNode {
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
    svgPath({ d: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z' }),
    svgPath({ d: 'M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z' }),
    svgPath({ d: 'M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0' }),
    svgPath({ d: 'M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5' }),
  );
}

function TrashIcon(size: number): VNode {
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
    svgPath({ d: 'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }),
    svgPath({ d: 'M10 11v6M14 11v6' }),
  );
}
