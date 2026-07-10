import { div, p, span, strong, button, svgSvg, svgPath } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { MyUsageResponse } from '@web-deploy/shared-types';
import { DEFAULT_RESOURCE_LIMITS } from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';
import { PageHeader, Section } from '../../components/ProjectSection.ts';
import {
  UsageMeter,
  formatMiAsGi,
  formatCpuM,
  formatGi,
  formatBytes,
  formatDate,
  codeLike,
} from '../../components/usage-meter.ts';

/**
 * Usage & limits page — surfaces the authenticated user's effective resource
 * ceilings + live-computed usage. Two sections per resource family:
 *
 *   - Compute (memory + CPU aggregate, with per-deploy caps)
 *   - Storage (disk image storage across projects)
 *   - Network (monthly egress, with reset date)
 *   - Per-deployment limits (read-only display of the per-deploy caps so
 *     users know what each new deploy gets)
 *
 * Each meter is a colored horizontal bar — green under 70%, amber under 90%,
 * red at or above 90%. The numbers next to the bar use GiB/milliseconds raw
 * values plus a friendly percentage.
 *
 * Limits shown here are the user's EFFECTIVE limits — admin override if set,
 * otherwise the platform default. Editing happens on the /users admin page
 * (non-admins see this page read-only).
 */

type UsageState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: MyUsageResponse };

export function SettingsUsagePage(): VNode {
  const state = createState<UsageState>({ kind: 'loading' });

  async function reload(): Promise<void> {
    state.value = { kind: 'loading' };
    try {
      const data = await api.getMyUsage();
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
        'Memory, CPU, disk, and monthly network egress across your projects. Aggregate ceilings apply to the sum of all your running deployments; per-deploy caps apply to each new deploy.',
    }),
    reactive(state, (s) => {
      if (s.kind === 'loading') {
        return div(p({ className: 'muted' }, 'Loading…'));
      }
      if (s.kind === 'error') {
        return div(p({ className: 'form__error' }, s.message));
      }
      const { limits, usage } = s.data;
      return div(
        // ─── Compute ────────────────────────────────────────────────────
        Section(
          {
            title: 'Compute',
            subtitle:
              'Bars show actual usage from metrics-server (what your pods are really using). The "allocated" line under each meter is the deploy-gating ceiling — each deploy reserves its per-deploy cap from these totals, and that is what gates new deploys.',
          },
          UsageMeter({
            label: 'Memory',
            used: usage.actualMemoryMi ?? usage.memoryMi,
            limit: limits.maxMemoryMi,
            formatValue: formatMiAsGi,
            secondaryLabel: 'allocated',
            actual:
              usage.actualMemoryMi !== undefined && usage.memoryMi > 0
                ? { value: usage.memoryMi }
                : undefined,
          }),
          UsageMeter({
            label: 'CPU',
            used: usage.actualCpuM ?? usage.cpuM,
            limit: limits.maxCpuM,
            formatValue: formatCpuM,
            secondaryLabel: 'allocated',
            actual:
              usage.actualCpuM !== undefined && usage.cpuM > 0
                ? { value: usage.cpuM }
                : undefined,
          })
        ),
        // ─── Storage ────────────────────────────────────────────────────
        Section(
          {
            title: 'Storage',
            subtitle:
              'Total image storage across all your projects in the registry. Old deploys accumulate; delete unused images to reclaim space.',
          },
          UsageMeter({
            label: 'Disk',
            used: usage.diskGi,
            limit: limits.maxDiskGi,
            formatValue: formatGi,
          })
        ),
        // ─── Network ────────────────────────────────────────────────────
        Section(
          {
            title: 'Network',
            subtitle: `Monthly egress. Resets on ${formatDate(usage.resetsAt)}.`,
          },
          UsageMeter({
            label: 'Egress',
            used: usage.networkBytes,
            limit: limits.maxNetworkBytesPerMonth,
            formatValue: formatBytes,
          }),
          div(
            { className: 'settings__hint' },
            'Month anchor: ',
            codeLike(usage.networkMonthAnchor.slice(0, 10)),
            usage.networkLastRefreshedAt
              ? span(
                  {},
                  ' · Last refreshed ',
                  codeLike(usage.networkLastRefreshedAt.slice(0, 19).replace('T', ' '))
                )
              : span({})
          ),
        ),
        // ─── Per-deployment limits (read-only) ──────────────────────────
        Section(
          {
            title: 'Per-deployment limits',
            subtitle:
              'Every new deployment gets these caps. Admins can override them on the Users page.',
          },
          div(
            { className: 'usage-caps-grid' },
            CapCell({ label: 'Memory per deploy', value: formatLimit(limits.perDeployMemoryMi, (n) => `${n} MiB`) }),
            CapCell({ label: 'CPU per deploy', value: formatLimit(limits.perDeployCpuM, (n) => `${n} m`) }),
            CapCell({ label: 'Aggregate memory', value: formatLimit(limits.maxMemoryMi, (n) => `${n} MiB`) }),
            CapCell({ label: 'Aggregate CPU', value: formatLimit(limits.maxCpuM, (n) => `${n} m`) }),
            CapCell({ label: 'Max deployments', value: formatLimit(limits.maxDeployments, (n) => String(n)) }),
            CapCell({ label: 'Disk ceiling', value: formatLimit(limits.maxDiskGi, (n) => `${n} GiB`) }),
            CapCell({
              label: 'Network / month',
              value: formatLimit(limits.maxNetworkBytesPerMonth, (n) => formatBytes(n)),
            }),
          ),
          // Detect default vs override so users understand whether the admin
          // has customized anything.
          isDefault(limits)
            ? div(
                { className: 'settings__hint' },
                'Currently using platform defaults. An admin can override these on the Users page.'
              )
            : div(
                { className: 'settings__hint' },
                'Custom limits applied by an admin. Reset any field to the platform default by entering ',
                codeLike(String(DEFAULT_RESOURCE_LIMITS.perDeployMemoryMi)),
                ' for memory, etc.'
              )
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

// ─── Meter component ────────────────────────────────────────────────────────

// UsageMeter + formatters (formatMi, formatCpu, formatGi, formatBytes,
// formatDate, formatAge, codeLike) now live in
// `components/usage-meter.ts` so the project-scoped Usage page can share
// the same look-and-feel. This file imports them at the top.

function CapCell(props: { label: string; value: string }): VNode {
  return div(
    { className: 'usage-caps-cell' },
    span({ className: 'usage-caps-cell__label' }, props.label),
    span({ className: 'usage-caps-cell__value' }, props.value)
  );
}

/**
 * Format a nullable limit field for read-only display. `null` = unlimited →
 * renders "Unlimited"; otherwise delegates to the supplied formatter.
 */
function formatLimit(v: number | null, fmt: (n: number) => string): string {
  return v === null ? 'Unlimited' : fmt(v);
}

function isDefault(limits: {
  perDeployMemoryMi: number | null;
  perDeployCpuM: number | null;
  maxMemoryMi: number | null;
  maxCpuM: number | null;
  maxDeployments: number | null;
  maxDiskGi: number | null;
  maxNetworkBytesPerMonth: number | null;
}): boolean {
  return (
    limits.perDeployMemoryMi === DEFAULT_RESOURCE_LIMITS.perDeployMemoryMi &&
    limits.perDeployCpuM === DEFAULT_RESOURCE_LIMITS.perDeployCpuM &&
    limits.maxMemoryMi === DEFAULT_RESOURCE_LIMITS.maxMemoryMi &&
    limits.maxCpuM === DEFAULT_RESOURCE_LIMITS.maxCpuM &&
    limits.maxDeployments === DEFAULT_RESOURCE_LIMITS.maxDeployments &&
    limits.maxDiskGi === DEFAULT_RESOURCE_LIMITS.maxDiskGi &&
    limits.maxNetworkBytesPerMonth === DEFAULT_RESOURCE_LIMITS.maxNetworkBytesPerMonth
  );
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
