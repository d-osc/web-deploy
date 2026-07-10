import { div, p, span, strong, button, code, svgSvg, svgPath } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { ProjectUsageResponse } from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';
import {
  UsageMeter,
  formatMi,
  formatCpu,
  formatGi,
  formatBytes,
  formatAge,
  formatDate,
} from '../../components/usage-meter.ts';

/**
 * Project-scoped Usage page — answers "how much of THIS project's quota are
 * its deploys eating?" Shows disk + allocated compute against the project's
 * OWN limits (per-project override, else owner's, else platform default),
 * plus a per-deployment table with live actuals.
 *
 * Intentionally narrower than `/settings/usage`: no aggregate "all limits"
 * grid, no user-wide rollup. Just the meters that answer "is this project
 * near its own ceilings?" — disk, memory, CPU, network egress, and a
 * per-deploy breakdown. The project's full limit values live on the Project
 * Settings page (editable by owner/admin).
 *
 * The page calls `GET /api/projects/:id/usage` once and renders everything
 * from that response; the Refresh button re-fetches. Allocated numbers are
 * deterministic from deployment records; actual numbers come from an
 * on-demand metrics-server call (≤60s stale — metrics-server's scrape
 * cadence). Network egress comes from CF Zone Analytics filtered by this
 * project's hostnames (best-effort — the section is hidden when CF Zone
 * Analytics isn't configured).
 */

type UsageState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: ProjectUsageResponse };

export function ProjectUsagePage(props: { projectId: string }): VNode {
  const { projectId } = props;
  const state = createState<UsageState>({ kind: 'loading' });

  async function reload(): Promise<void> {
    state.value = { kind: 'loading' };
    try {
      const data = await api.getProjectUsage(projectId);
      state.value = { kind: 'ready', data };
    } catch (err) {
      state.value = {
        kind: 'error',
        message: err instanceof ApiError ? err.message : String(err),
      };
    }
  }

  reload();

  return div(
    { className: 'container' },
    PageHeader({
      icon: GaugeIcon(18),
      title: 'Usage',
      subtitle:
        "This project's resource usage against its own limits. Disk comes from Harbor image storage; allocated compute is each running deploy's per-deploy cap; actual comes from a live metrics-server snapshot; network egress comes from Cloudflare Zone Analytics for this project's hostnames.",
    }),
    reactive(state, (s) => {
      if (s.kind === 'loading') {
        return div(p({ className: 'muted' }, 'Loading…'));
      }
      if (s.kind === 'error') {
        return div(p({ className: 'form__error' }, s.message));
      }
      const { limits, usage, deployments } = s.data;
      return div(
        // ─── Storage ────────────────────────────────────────────────────
        Section(
          {
            title: 'Storage',
            subtitle:
              'Total image storage for this project in the registry, against this project\'s disk ceiling. Old deploys accumulate; delete unused ones to reclaim space.',
          },
          UsageMeter({
            label: 'Disk',
            used: usage.diskGi,
            limit: limits.maxDiskGi,
            formatValue: formatGi,
          })
        ),
        // ─── Network ────────────────────────────────────────────────────
        // Rendered only when the backend actually returned egress data.
        // When CF Zone Analytics isn't configured (dev env, missing token
        // scope, query failed), the field stays undefined and this section
        // is omitted entirely — same "hide if unavailable" contract the
        // disk meter would use if Harbor were down.
        usage.networkEgressBytes !== undefined && usage.networkMonthAnchor
          ? Section(
              {
                title: 'Network',
                subtitle: `Monthly egress from this project's hostnames on the platform zone since ${formatDate(usage.networkMonthAnchor)}. Custom domains on your own Cloudflare account are not counted — their traffic isn't queryable with the platform token.`,
              },
              UsageMeter({
                label: 'Egress',
                used: usage.networkEgressBytes,
                // Projects have no per-project network cap — the ceiling
                // shown is the OWNER's monthly budget, for "this project is
                // X% of your total" framing. Surfaced in the hint below so
                // users understand the bar isn't a project-specific limit.
                limit: limits.maxNetworkBytesPerMonth,
                formatValue: formatBytes,
              }),
              div(
                { className: 'settings__hint' },
                'The ceiling above is your account-wide monthly network budget — projects do not have individual network caps. CF Analytics aggregates daily, so today\'s traffic may not appear until the next aggregation tick.'
              )
            )
          : null,
        // ─── Compute ────────────────────────────────────────────────────
        // Meter shows ACTUAL usage vs the PER-DEPLOY cap (the ceiling an
        // individual deploy can use). This matches the user's mental model —
        // "how full is this deploy against its cap?" — and is intuitive for
        // the common single-deploy case. Multi-deploy projects would need a
        // different framing (sum vs aggregate); revisit if/when that lands.
        //
        // The "allocated" secondary line shows what's reserved (sum of
        // per-deploy caps across running deploys). For one deploy, that
        // equals the cap shown in the meter — redundant but consistent.
        //
        // When metrics-server hasn't reported yet (recently-deployed pods,
        // metrics-server outage), we fall back to allocated as the primary
        // value so the meter still renders something useful rather than 0.
        Section(
          {
            title: 'Compute',
            subtitle:
              "Bars show what this project's pods are really using vs. each deploy's per-deploy cap. \"allocated\" underneath is the reserved cap across all running deploys. Until metrics-server reports (~60s after deploy), the bar reflects allocated only.",
          },
          UsageMeter({
            label: 'Memory',
            used: usage.actualMemoryMi ?? usage.allocatedMemoryMi,
            limit: limits.perDeployMemoryMi,
            formatValue: formatMi,
            secondaryLabel: 'allocated',
            actual:
              usage.actualMemoryMi !== undefined && usage.allocatedMemoryMi > 0
                ? { value: usage.allocatedMemoryMi }
                : undefined,
          }),
          UsageMeter({
            label: 'CPU',
            used: usage.actualCpuM ?? usage.allocatedCpuM,
            limit: limits.perDeployCpuM,
            formatValue: formatCpu,
            secondaryLabel: 'allocated',
            actual:
              usage.actualCpuM !== undefined && usage.allocatedCpuM > 0
                ? { value: usage.allocatedCpuM }
                : undefined,
          })
        ),
        // ─── Per-deployment table ───────────────────────────────────────
        Section(
          {
            title: 'Deployments',
            subtitle:
              "Each deployment with its allocated cap and live actual. Rows without an \"actual\" line either have no running pod (failed/destroyed) or haven't been scraped by metrics-server yet (~60s).",
          },
          deployments.length === 0
            ? p({ className: 'muted' }, 'No deployments for this project yet.')
            : DeployTable({ deployments })
        ),
        // ─── Refresh button ─────────────────────────────────────────────
        div(
          { className: 'settings__actions' },
          button(
            {
              className: 'btn',
              onclick: () => {
                void reload();
              },
            },
            'Refresh'
          )
        )
      );
    })
  );
}

// ─── Per-deploy table ───────────────────────────────────────────────────────

/**
 * Table of deployments with their resource numbers. Six columns:
 * id (short, monospace), status badge, age, allocated MiB, allocated m,
 * actual line (combined mem+cpu).
 *
 * Rendered as a CSS grid (not a real <table>) to match the rest of the
 * dashboard's layout vocabulary and stay responsive at narrow widths.
 */
function DeployTable(props: {
  deployments: ProjectUsageResponse['deployments'];
}): VNode {
  return div(
    { className: 'usage-deploy-table' },
    div(
      { className: 'usage-deploy-table__head' },
      span({ className: 'usage-deploy-table__cell' }, 'Deploy'),
      span({ className: 'usage-deploy-table__cell' }, 'Status'),
      span({ className: 'usage-deploy-table__cell' }, 'Age'),
      span({ className: 'usage-deploy-table__cell' }, 'Allocated'),
      span({ className: 'usage-deploy-table__cell' }, 'Actual')
    ),
    ...props.deployments.map((d) => DeployRow({ d }))
  );
}

function DeployRow(props: { d: ProjectUsageResponse['deployments'][number] }): VNode {
  const { d } = props;
  const hasActual = d.actualMemoryMi !== undefined || d.actualCpuM !== undefined;
  return div(
    { className: 'usage-deploy-table__row' },
    div(
      { className: 'usage-deploy-table__cell' },
      code(shortenId(d.id))
    ),
    div(
      { className: 'usage-deploy-table__cell' },
      span({ className: `deploy-status deploy-status--${d.status}` }, d.status)
    ),
    div(
      { className: 'usage-deploy-table__cell muted' },
      formatAge(d.createdAt)
    ),
    div(
      { className: 'usage-deploy-table__cell' },
      d.allocatedMemoryMi === null
        ? span(
            {},
            strong('∞'),
            span({ className: 'muted' }, ' · '),
            strong('∞')
          )
        : d.allocatedMemoryMi > 0
          ? span(
              {},
              strong(formatMi(d.allocatedMemoryMi)),
              span({ className: 'muted' }, ' · '),
              strong(formatCpu(d.allocatedCpuM ?? 0))
            )
          : span({ className: 'muted' }, '—')
    ),
    div(
      { className: 'usage-deploy-table__cell' },
      hasActual
        ? span(
            {},
            strong(formatMi(d.actualMemoryMi ?? 0)),
            span({ className: 'muted' }, ' · '),
            strong(formatCpu(d.actualCpuM ?? 0))
          )
        : span({ className: 'muted' }, 'collecting…')
    )
  );
}

function shortenId(id: string): string {
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

// ─── Inline icon ────────────────────────────────────────────────────────────

function GaugeIcon(size: number): VNode {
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
    svgPath({ d: 'M12 14a2 2 0 1 0 2 2' }),
    svgPath({ d: 'M12 14L18 8' }),
    svgPath({ d: 'M3.5 18a9 9 0 1 1 17 0' })
  );
}
