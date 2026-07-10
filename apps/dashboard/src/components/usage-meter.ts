import { div, span, strong } from '@elitjs/el';
import type { VNode } from '@elitjs/core';

/**
 * Shared Usage meter + formatting helpers. Used by both the user-scoped
 * `/settings/usage` page and the project-scoped `/projects/:id/usage` page
 * so the look-and-feel stays identical across them.
 *
 * Color thresholds (< 70% green / < 90% amber / ≥ 90% red) and the
 * "allocated vs actual" two-line pattern are identical across both pages
 * — pulling them into one module guarantees that.
 */

export interface UsageMeterProps {
  label: string;
  used: number;
  /**
   * The ceiling. `null` = unlimited — the meter renders as
   * "<used> / ∞" with no fill (no percentage meaningful). Otherwise the
   * standard `<used> / <limit> (XX%)` form with a colored bar.
   */
  limit: number | null;
  formatValue: (n: number) => string;
  /**
   * Optional real-usage snapshot (from metrics-server). When present, renders a
   * small muted line under the bar: "actual: <value> (Xmin ago)". Distinct
   * from `used` (which is the allocated ceiling) so users can tell "what my
   * pods are really using" vs "what's reserved against my quota".
   *
   * `secondaryLabel` overrides the literal prefix (default "actual"). The
   * project Usage page uses this to swap the roles — actual becomes the
   * primary `used`, allocated becomes the secondary line — so the page can
   * show "15 MiB / 512 MiB" (real usage vs cap) up top while keeping the
   * deploy-gating number visible below as "allocated: 512 MiB".
   */
  actual?: { value: number; snapshotAt?: string };
  secondaryLabel?: string;
}

/**
 * Horizontal usage meter with colored fill. Color thresholds:
 *   - < 70% → green (--success)
 *   - < 90% → amber (--warning)
 *   - ≥ 90% → red   (--danger)
 *
 * Drives the fill width via an inline style — the CSS class can't read the
 * dynamic percentage. The track is a fixed 100% wide strip so all meters
 * line up regardless of limit.
 *
 * When `limit` is `null` (= unlimited), the meter shows "<used> / ∞" with no
 * fill and no percentage — there's no meaningful "X% of infinity".
 */
export function UsageMeter(props: UsageMeterProps): VNode {
  const unlimited = props.limit === null;
  const effectiveLimit = props.limit ?? 0;
  const ratio = !unlimited && effectiveLimit > 0 ? Math.min(props.used / effectiveLimit, 1) : 0;
  const pct = Math.round(ratio * 100);
  const color =
    pct >= 90 ? 'var(--danger)' : pct >= 70 ? 'var(--warning)' : 'var(--success)';
  return div(
    { className: 'usage-meter' },
    div(
      { className: 'usage-meter__head' },
      span({ className: 'usage-meter__label' }, props.label),
      span(
        { className: 'usage-meter__value' },
        unlimited
          ? `${props.formatValue(props.used)} / ∞`
          : `${props.formatValue(props.used)} / ${props.formatValue(props.limit as number)}`,
        unlimited
          ? span({ className: 'usage-meter__pct' }, 'unlimited')
          : span({ className: 'usage-meter__pct' }, `${pct}%`)
      )
    ),
    div(
      { className: 'usage-meter__track' },
      div({
        className: 'usage-meter__fill',
        style: { width: unlimited ? '0%' : `${pct}%`, backgroundColor: color },
      })
    ),
    props.actual
      ? div(
          { className: 'usage-meter__actual' },
          `${props.secondaryLabel ?? 'actual'}: `,
          strong(props.actual.value === 0 ? 'idle' : props.formatValue(props.actual.value)),
          // Snapshot age in human terms. If we don't have a timestamp yet
          // (the scraper hasn't stamped one), say "collecting data…". For
          // deterministic values (no snapshotAt — e.g. allocated), we omit
          // the freshness hint entirely to avoid implying a scrape time.
          props.actual.snapshotAt
            ? span({ className: 'muted' }, ` · ${formatAge(props.actual.snapshotAt)}`)
            : props.secondaryLabel
              ? span({})
              : span({ className: 'muted' }, ' · collecting data…')
        )
      : span()
  );
}

// ─── Formatting helpers ─────────────────────────────────────────────────────

export function formatMi(mi: number): string {
  if (mi >= 1024) return `${(mi / 1024).toFixed(2)} GiB`;
  return `${mi} MiB`;
}

/**
 * Always format a MiB value as GiB (2 decimals). Used on the user-level
 * `/settings/usage` page where limits are in the multi-GiB range and showing
 * "10 MiB / 2048 MiB" is less readable than "0.01 GiB / 2.00 GiB".
 */
export function formatMiAsGi(mi: number): string {
  return `${(mi / 1024).toFixed(2)} GiB`;
}

export function formatCpu(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(2)} cores`;
  return `${m} m`;
}

/**
 * Always format a millicore value as `Nm` (never collapse to cores). Used on
 * the user-level page so the meter reads "10 m / 2000 m" consistently instead
 * of swapping units between used (small) and limit (large).
 */
export function formatCpuM(m: number): string {
  return `${m} m`;
}

export function formatGi(gi: number): string {
  return `${gi.toFixed(2)} GiB`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GiB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(2)} KiB`;
  return `${bytes} B`;
}

/**
 * Humanized "X minutes ago" for snapshot timestamps. Returns "<1min ago"
 * for very recent (the scraper ticks every 5min so anything under 1min is
 * fresh), or the raw time if parsing fails. Bounded at hours because the
 * scraper is on a 5-minute cadence — seeing "3 hours ago" already tells
 * the user something is wrong without exact-minute precision.
 */
export function formatAge(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const secs = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (secs < 60) return '<1min ago';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}min ago`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ago`;
}

/**
 * Locale-formatted "Month Dayth" for billing anchors / reset dates. Falls
 * back to the raw ISO string if the date is unparseable. Used by the
 * network meter's "Resets on <date>" caption.
 */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
}

export function codeLike(text: string): VNode {
  return span({ className: 'usage-inline-code' }, text);
}
