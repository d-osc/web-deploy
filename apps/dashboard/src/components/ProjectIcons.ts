import { svgSvg, svgPath, svgCircle, svgPolygon, svgPolyline, svgLine } from '@elitjs/el';
import type { VNode } from '@elitjs/core';

/**
 * SVG icons for the projects list. Two families:
 *
 * 1. FrameworkIcon — picks the right logo based on `project.framework`:
 *    Next.js, Vite, Node.js, or a generic "static" cube. All use
 *    `fill: currentColor` so they adapt to light/dark themes — EXCEPT
 *    Vite, whose yellow-on-indigo logo is brand-locked (same convention
 *    as the Google G on the login page).
 *
 * 2. ProviderIcon — small inline mark for the git source row:
 *    GitHub mark, GitLab fox silhouette, Bitbucket blue mark, or a
 *    paper-stack icon for zip uploads. All monochrome currentColor so
 *    they read at 14px in either theme.
 *
 * 3. EmptyProjectsIcon — large illustration for the empty state.
 *    A dashed-border folder/cube outline, drawn purely with SVG strokes.
 *
 * Paths cribbed from simple-icons (MIT) and trimmed. Kept inline rather
 * than imported from an icon library so the bundle stays small and so
 * the icons participate in currentColor theming.
 */

// ─── Framework icons ────────────────────────────────────────────────────

// Next.js — circle with a stylized N. White-on-black badge (the official
// mark) is too heavy at 18px in dark mode; using currentColor keeps the
// shape readable on any tile.
function NextIcon(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
    svgCircle({ cx: 12, cy: 12, r: 11, fill: 'currentColor' }),
    svgPath({
      d: 'M8 16.5V7.5L16.5 17.5V7.5',
      stroke: 'var(--bg-elevated)',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      fill: 'none',
    })
  );
}

// Vite — yellow sun on indigo/purple background. Brand-locked, same as the
// Google G convention. The yellow + purple IS the brand recognition.
function ViteIcon(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
    svgPath({
      d: 'M12 2L3 13h6l-1 9 10-12h-6l1-8z',
      fill: '#a78bfa', // soft indigo backdrop (tokenized later if needed)
    }),
    svgPath({
      d: 'M12 5.5L6 12.5h4.5l-.5 6.5 6.5-7.5H12l.5-4z',
      fill: '#facc15', // yellow bolt
    })
  );
}

// Node.js — hexagon mark with a stylized N. Single-color currentColor so it
// adapts to themes (the official Node green would clash with our accent
// purple in dark mode).
function NodeIcon(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' },
    svgPolygon({
      points: '12,2 21,7 21,17 12,22 3,17 3,7',
      stroke: 'currentColor',
      'stroke-width': 1.6,
      'stroke-linejoin': 'round',
      fill: 'none',
    }),
    svgPath({
      d: 'M9 15.5V8.5L15.5 16V8.5',
      stroke: 'currentColor',
      'stroke-width': 1.6,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      fill: 'none',
    })
  );
}

// Static / unknown — a generic "package" cube. Used as fallback for
// frameworks we don't have a specific mark for (Astro, Remix, plain HTML,
// python, etc.).
function StaticIcon(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    svgPath({ d: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' }),
    svgPolyline({ points: '3.27,6.96 12,12.01 20.73,6.96' }),
    svgLine({ x1: 12, y1: 22.08, x2: 12, y2: 12 })
  );
}

// Helper — pick the right framework icon. Lowercase + substring match so
// 'nextjs', 'Next.js', 'NEXT' all resolve. Unknown → StaticIcon.
export function FrameworkIcon({ framework, size = 18 }: { framework: string; size?: number }): VNode {
  const f = framework.toLowerCase();
  if (f.includes('next')) return NextIcon(size);
  if (f.includes('vite')) return ViteIcon(size);
  if (f.includes('node')) return NodeIcon(size);
  return StaticIcon(size);
}

// ─── Provider icons ─────────────────────────────────────────────────────

// GitHub mark — single-path, currentColor. Same shape as the icon in
// Login.ts so the two stay in sync.
function GitHubMark(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
    svgPath({
      d: 'M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z',
    })
  );
}

// GitLab — simplified fox-tanuki mark. Single path, currentColor.
function GitLabMark(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
    svgPath({
      d: 'M23.955 13.587l-1.34-4.135a.7.7 0 0 0-.04-.11l-2.66-8.195a.69.69 0 0 0-1.32 0l-2.65 8.18H7.97L5.32 1.146a.69.69 0 0 0-1.32 0l-2.66 8.186a.7.7 0 0 0-.04.11L.045 13.587a.69.69 0 0 0 .25.77l11.65 8.46a.69.69 0 0 0 .81 0l11.65-8.46a.69.69 0 0 0 .255-.77zM19.41 5.84l1.735 5.345h-3.47l1.735-5.345zm-14.82 0l1.736 5.345H2.86L4.59 5.84zM12 21.39l-5.295-7.445h3.68L12 18.51l1.615-4.565h3.68L12 21.39z',
    })
  );
}

// Bitbucket — single-color mark, currentColor.
function BitbucketMark(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
    svgPath({
      d: 'M.778 1.213A.778.778 0 0 0 .017 2.094L3.32 21.912a1.05 1.05 0 0 0 1.034.882h10.95a.778.778 0 0 0 .778-.654l1.49-9.364h4.066a.778.778 0 0 0 .778-.778V6.59a.778.778 0 0 0-.778-.778h-3.79l.566-3.56a.778.778 0 0 0-.778-.91L.778 1.213zm9.295 13.18a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12z',
    })
  );
}

// Zip — paper-stack icon for sourceKind='zip'. Stroke currentColor.
function ZipIcon(size: number): VNode {
  return svgSvg(
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    svgPath({ d: 'M21 8v13H3V8' }),
    svgPath({ d: 'M1 3h22v5H1z' }),
    svgPath({ d: 'M10 12h4' })
  );
}

// Helper — pick the right provider icon. 'zip' is the sourceKind, not a
// provider, but the Projects list calls it like one for the source row.
export function ProviderIcon({ provider, size = 14 }: { provider: string; size?: number }): VNode {
  const p = provider.toLowerCase();
  if (p === 'github') return GitHubMark(size);
  if (p === 'gitlab') return GitLabMark(size);
  if (p === 'bitbucket') return BitbucketMark(size);
  if (p === 'zip') return ZipIcon(size);
  return ZipIcon(size); // unknown → zip-shape reads as "no repo"
}

// ─── Empty state illustration ───────────────────────────────────────────

// Large dashed-border folder/cube — used in the empty state. Stroke
// currentColor; size is fixed for layout consistency.
export function EmptyProjectsIcon(): VNode {
  return svgSvg(
    {
      width: 56,
      height: 56,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.4,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'stroke-dasharray': '0.5 1.2',
      'aria-hidden': 'true',
      className: 'projects__empty-icon',
    },
    svgPath({ d: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' }),
    svgPolyline({ points: '3.27,6.96 12,12.01 20.73,6.96' }),
    svgLine({ x1: 12, y1: 22.08, x2: 12, y2: 12 })
  );
}
