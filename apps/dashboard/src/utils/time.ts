/**
 * Compact relative time formatter: 'just now', '5m ago', '3h ago', '2d ago',
 * then falls back to 'Mon D' (e.g. 'Jan 4') for the same year, or
 * 'Mon D, YYYY' (e.g. 'Dec 12, 2024') for older.
 *
 * Returns '' for falsy / unparsable input so callers can render an em dash
 * placeholder without a separate null check.
 *
 * Used by Projects.ts (last deploy timestamp on cards). Reusable elsewhere
 * — DeploymentLogs.ts and project/Deployments.ts currently use raw
 * toLocaleString which is noisy on small surfaces.
 */
export function timeAgo(iso: string | undefined | null): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const now = Date.now();
  const diffSec = Math.max(0, Math.round((now - then) / 1000));

  if (diffSec < 45) return 'just now';
  if (diffSec < 90) return '1m ago';

  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;

  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;

  // Older than a week → absolute date. Same year skips the year; previous
  // years include it. Matches GitHub/Vercel card convention.
  const d = new Date(then);
  const nowYear = new Date(now).getFullYear();
  const month = d.toLocaleString('en-US', { month: 'short' });
  if (d.getFullYear() === nowYear) return `${month} ${d.getDate()}`;
  return `${month} ${d.getDate()}, ${d.getFullYear()}`;
}
