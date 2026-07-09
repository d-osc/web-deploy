import { div, h2, p, button, a, code, span } from '@elitjs/el';
import { reactive, createState } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { Deployment, DeploymentStatus } from '@web-deploy/shared-types';
import { api } from '../../api/client.ts';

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
 * any deployment is queued/building/deploying, stops when all settle.
 *
 * Cancel/Retry/Rollback all surface errors via window.alert (no inline status
 * banner because they're per-deployment and rarely used); Deploy surfaces
 * inline since it's the primary action. Each row links to the logs view at
 * /deployments/:id/logs.
 *
 * Lifted from ProjectDetail.ts lines 774–797 (deployments section),
 * 158–214 (polling + handlers), and 1096–1220 (deploymentCard + helpers).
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
        'Rollback to this deployment? A new deployment will be created using the same image, with no rebuild.'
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
        'Cancel this deployment? Its build job and any partial k8s resources will be torn down.'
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
        'Retry this deployment? A new deployment will be created from the same source.'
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
    // Stronger confirmation for ready deploys — they may be the currently
    // active one, and deleting it drops the project-stable URL to 503 until
    // a new deploy or rollback. Inflight/failed deploys are safer to remove.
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
      return div(
        div(
          { className: 'page__header page__header--compact' },
          h2({ className: 'detail__heading' }, 'Deployments'),
          button({ className: 'btn btn--primary', onclick: onDeploy }, 'Deploy')
        ),
        s.deployments.length === 0
          ? p({ className: 'muted' }, 'No deployments yet. Click Deploy to start.')
          : div(
              { className: 'deployment-list' },
              ...s.deployments.map((d) =>
                deploymentCard(
                  d,
                  () => onRollback(d.id),
                  () => onCancel(d.id),
                  () => onRetry(d.id),
                  () => onDelete(d.id, d.status)
                )
              )
            )
      );
    })
  );
}

function deploymentCard(
  d: Deployment,
  onRollback: () => void,
  onCancel: () => void,
  onRetry: () => void,
  onDelete: () => void
): VNode {
  const isPreview = d.kind === 'preview';
  const cardClass = `deployment-card${isPreview ? ' deployment-card--preview' : ''}`;
  const metaSuffix = d.autoRollbackFrom
    ? ` · auto-rollback from ${d.autoRollbackFrom.slice(0, 8)}`
    : d.rolledBackFrom
      ? ' · rollback'
      : d.status === 'destroyed'
        ? ' · destroyed'
        : '';
  const durationLabel = formatDuration(d);
  const metaText = isPreview
    ? `PR #${d.prNumber} · ${d.framework} · ${new Date(d.createdAt).toLocaleString()}${metaSuffix}${durationLabel}`
    : `${d.framework} · ${new Date(d.createdAt).toLocaleString()}${metaSuffix}${durationLabel}`;
  const inflight = ACTIVE_STATUSES.has(d.status);
  return div(
    { className: cardClass },
    div(
      { className: 'deployment-card__row' },
      statusBadge(d.status),
      isPreview
        ? div({ className: 'deployment-card__pr-badge' }, `PR #${d.prNumber}`)
        : null,
      d.prTitle && isPreview
        ? div({ className: 'deployment-card__meta' }, truncate(d.prTitle, 60))
        : null,
      div({ className: 'deployment-card__meta' }, metaText),
      a(
        { className: 'deployment-card__url', href: `/deployments/${d.id}/logs` },
        'View Logs'
      ),
      inflight
        ? button({ className: 'btn envvar__remove', onclick: onCancel }, 'Cancel')
        : null,
      d.status === 'failed'
        ? button({ className: 'btn', onclick: onRetry }, 'Retry')
        : null,
      d.status === 'ready' && !isPreview
        ? button({ className: 'btn', onclick: onRollback }, 'Rollback to this')
        : null,
      // Permanently remove this deployment + its k8s workloads + image tag.
      // Visible on every row (any status) because we treat this as the
      // history-prune action; the confirm dialog warns extra-loudly when
      // the deploy is currently 'ready' (it might be the active stable URL).
      button(
        { className: 'btn envvar__remove', onclick: onDelete, title: 'Permanently delete this deployment' },
        'Delete'
      )
    ),
    d.prUrl && isPreview
      ? a(
          { className: 'deployment-card__url', href: d.prUrl, target: '_blank' },
          d.prUrl
        )
      : null,
    d.imageTag ? div({ className: 'deployment-card__image' }, d.imageTag) : null,
    d.url
      ? a(
          {
            className: 'deployment-card__url',
            href: d.url,
            target: '_blank',
            // Show a hint when the pod isn't ready yet — the URL
            // resolves to the ingress but the app behind it may 503
            // until status flips to 'ready'.
            title:
              d.status === 'ready'
                ? 'Open deployment'
                : 'URL is live but pod may still be starting — status: ' +
                  d.status,
          },
          d.url
        )
      : null,
    // ─── Commit info (git deploys only) ─────────────────────────────────
    // Show short sha + commit message + author when available. Zip deploys
    // have source.sha='zip-<ts>' and no commitMessage; manual/legacy deploys
    // also have undefined commitMessage. Hidden for those rows.
    d.source.commitMessage || (d.source.sha && !d.source.sha.startsWith('zip-') && d.source.sha !== 'HEAD')
      ? div(
          { className: 'deployment-card__commit' },
          code({ className: 'deployment-card__sha' }, d.source.sha.slice(0, 7)),
          d.source.commitMessage
            ? span({ className: 'deployment-card__commit-msg' }, truncate(d.source.commitMessage, 80))
            : null,
          d.source.commitAuthor
            ? span({ className: 'deployment-card__commit-author muted' }, ` · ${d.source.commitAuthor}`)
            : null
        )
      : null,
    d.errorMessage ? div({ className: 'deployment-card__error' }, d.errorMessage) : null
  );
}

function statusBadge(status: DeploymentStatus): VNode {
  return div({ className: `status status--${status}` }, status);
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function formatDuration(d: Deployment): string {
  if (d.status === 'queued') return '';
  const endMs = d.finishedAt ? new Date(d.finishedAt).getTime() : Date.now();
  const startMs = new Date(d.createdAt).getTime();
  let ms = endMs - startMs;
  if (!Number.isFinite(ms) || ms < 0) return '';
  ms = Math.round(ms / 1000) * 1000;
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  let label: string;
  if (h > 0) label = `${h}h ${m}m`;
  else if (m > 0) label = `${m}m ${sec}s`;
  else label = `${sec}s`;
  return ` · ${d.finishedAt ? label : `${label} so far`}`;
}
