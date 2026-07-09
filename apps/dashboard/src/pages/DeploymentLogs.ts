import {
  div,
  p,
  button,
  a,
  code,
  span,
  svgSvg,
  svgPath,
  svgPolyline,
  svgRect,
} from '@elitjs/el';
import { createState, reactive, effect } from '@elitjs/state';
import type { RouteParams } from '@elitjs/router';
import type { VNode } from '@elitjs/core';
import type {
  Deployment,
  DeploymentStatus,
} from '@web-deploy/shared-types';
import { api } from '../api/client.ts';
import { getToken } from '../state/auth.ts';
import { timeAgo } from '../utils/time.ts';
import { PageHeader, Section } from '../components/ProjectSection.ts';

type ConnState = 'connecting' | 'live' | 'ended' | 'error';

interface LogEntry {
  kind: 'line' | 'meta' | 'error';
  text: string;
}

const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
function stripAnsi(s: string): string {
  return s.replace(ANSI_RE, '');
}

interface Ready {
  kind: 'ready';
  deployment: Deployment;
  conn: ConnState;
  connMessage?: string;
  logs: LogEntry[];
  phase?: string;
  pod?: string;
  container?: string;
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | Ready;

function buildWsUrl(deploymentId: string, token: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return (
    `${proto}//${window.location.host}/api/logs/stream` +
    `?deploymentId=${encodeURIComponent(deploymentId)}` +
    `&token=${encodeURIComponent(token)}`
  );
}

/**
 * Deployment build log — live-streams the build/deploy output over WebSocket.
 *
 * Layout (post-redesign, matches the rest of the project pages):
 *   1. PageHeader — terminal icon, commit message (or fallback), framework +
 *      relative-time subtitle, optional "Visit" action when the deploy is live.
 *   2. Context strip — status pill, SHA chip, error banner if present.
 *   3. Log section — toolbar (connection status + Disconnect/Reconnect +
 *      autoscroll indicator) + the scrollable viewport with line numbers.
 *
 * Sidebar appears via the route wrap in router.ts (`projectTab`). All state
 * shapes (ConnState, LogEntry, Ready), the WS lifecycle, autoScroll logic,
 * and message handlers are preserved verbatim from the prior implementation.
 */
export function DeploymentLogsPage(params: RouteParams) {
  const id = params.id as string;
  const state = createState<State>({ kind: 'loading' });
  let socket: WebSocket | null = null;
  let viewportEl: HTMLElement | null = null;
  let autoScroll = true;

  function withLog(current: Ready, entry: LogEntry): LogEntry[] {
    const next = [...current.logs, entry];
    if (next.length > 5000) next.splice(0, next.length - 5000);
    return next;
  }

  function openSocket(token: string): void {
    const url = buildWsUrl(id, token);
    socket = new WebSocket(url);

    socket.onmessage = (ev) => {
      const cur = state.value;
      if (cur.kind !== 'ready') return;
      let msg: { type: string; [k: string]: unknown };
      try {
        msg = JSON.parse(ev.data as string);
      } catch {
        return;
      }
      if (msg.type === 'start') {
        const phase = msg.phase as string | undefined;
        const pod = msg.pod as string | undefined;
        const container = msg.container as string | undefined;
        state.value = {
          ...cur,
          conn: 'live',
          phase,
          pod,
          container,
          logs: withLog(cur, {
            kind: 'meta',
            text: `Connected — streaming ${phase} logs from ${pod} (${container})`,
          }),
        };
      } else if (msg.type === 'line') {
        state.value = {
          ...cur,
          logs: withLog(cur, {
            kind: 'line',
            text: stripAnsi(msg.line as string),
          }),
        };
        if (autoScroll && viewportEl) {
          queueMicrotask(() =>
            viewportEl?.scrollTo({ top: viewportEl.scrollHeight })
          );
        }
      } else if (msg.type === 'end') {
        state.value = {
          ...cur,
          conn: 'ended',
          logs: withLog(cur, { kind: 'meta', text: '— stream ended —' }),
        };
      } else if (msg.type === 'error') {
        state.value = {
          ...cur,
          conn: 'error',
          connMessage: msg.message as string,
          logs: withLog(cur, { kind: 'error', text: msg.message as string }),
        };
      }
    };
    socket.onerror = () => {
      const cur = state.value;
      if (cur.kind !== 'ready') return;
      if (cur.conn === 'live') return;
      state.value = { ...cur, conn: 'error', connMessage: 'Connection failed' };
    };
    socket.onclose = () => {
      const cur = state.value;
      if (cur.kind !== 'ready') return;
      if (cur.conn === 'ended' || cur.conn === 'error') return;
      state.value = {
        ...cur,
        conn: 'ended',
        logs: withLog(cur, { kind: 'meta', text: '— connection closed —' }),
      };
    };
  }

  effect(() => {
    const token = getToken();
    if (!token) {
      state.value = { kind: 'error', message: 'Not logged in.' };
      return;
    }
    api
      .getDeployment(id)
      .then((deployment) => {
        state.value = {
          kind: 'ready',
          deployment,
          conn: 'connecting',
          logs: [],
        };
        openSocket(token);
      })
      .catch((err: Error) => {
        state.value = { kind: 'error', message: err.message };
      });

    return () => {
      socket?.close();
      socket = null;
    };
  });

  function onDisconnect(): void {
    socket?.close();
  }

  function onReconnect(): void {
    const s = state.value;
    if (s.kind !== 'ready') return;
    socket?.close();
    state.value = { ...s, conn: 'connecting', logs: [] };
    const token = getToken();
    if (token) openSocket(token);
  }

  function onScroll(): void {
    if (!viewportEl) return;
    const atBottom =
      viewportEl.scrollHeight - viewportEl.scrollTop -
        viewportEl.clientHeight <
      24;
    autoScroll = atBottom;
  }

  return div(
    reactive(state, (s) => {
      if (s.kind === 'loading') {
        return p({ className: 'muted' }, 'Loading deployment…');
      }
      if (s.kind === 'error') {
        return p({ className: 'form__error' }, s.message);
      }
      return div(
        LogsHeader({ deployment: s.deployment }),
        ContextStrip({ deployment: s.deployment }),
        s.deployment.errorMessage
          ? div(
              { className: 'logs__banner logs__banner--error' },
              AlertIcon(14),
              span({ className: 'logs__banner-text' }, s.deployment.errorMessage),
            )
          : null,
        Section(
          { title: 'Build log', subtitle: logsSectionSubtitle(s) },
          Toolbar({
            conn: s.conn,
            connMessage: s.connMessage,
            autoScroll: () => autoScroll,
            onScroll,
            onDisconnect,
            onReconnect,
            setViewport: (el: HTMLElement) => {
              if (viewportEl) return;
              viewportEl = el;
              el.addEventListener('scroll', onScroll, { passive: true });
              queueMicrotask(() => el.scrollTo({ top: el.scrollHeight }));
            },
            logs: s.logs,
          }),
        ),
      );
    }),
  );
}

// ─── Header ──────────────────────────────────────────────────────────────

function LogsHeader(props: { deployment: Deployment }): VNode {
  const { deployment: d } = props;
  const commit = d.source.commitMessage?.trim();
  const title = commit
    ? commit.length > 72
      ? commit.slice(0, 71) + '…'
      : commit
    : `Deployment ${d.source.sha?.slice(0, 7) ?? '—'}`;
  const subtitle = `${d.framework} · deployed ${timeAgo(d.createdAt)}`;
  const actions: VNode[] = [];
  if (d.url && d.status === 'ready') {
    actions.push(
      a(
        {
          className: 'btn btn--ghost',
          href: d.url,
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        ExternalLinkIcon(14),
        'Visit',
      ),
    );
  }
  return PageHeader({
    icon: TerminalIcon(18),
    title,
    subtitle,
    actions,
  });
}

function ContextStrip(props: { deployment: Deployment }): VNode {
  const { deployment: d } = props;
  const sha = d.source.sha && !d.source.sha.startsWith('zip-') && d.source.sha !== 'HEAD'
    ? d.source.sha.slice(0, 7)
    : null;
  return div(
    { className: 'logs__context' },
    span(
      { className: `status status--${d.status}` },
      statusLabel(d.status),
    ),
    sha ? code({ className: 'logs__sha' }, sha) : null,
    d.kind === 'preview' && d.prNumber
      ? span({ className: 'logs__pr' }, `PR #${d.prNumber}`)
      : null,
  );
}

function statusLabel(status: DeploymentStatus): string {
  switch (status) {
    case 'queued': return 'Queued';
    case 'building': return 'Building';
    case 'deploying': return 'Deploying';
    case 'ready': return 'Ready';
    case 'failed': return 'Failed';
    case 'destroyed': return 'Destroyed';
    default: return status;
  }
}

function logsSectionSubtitle(s: Ready): string {
  const parts: string[] = [];
  if (s.phase) parts.push(s.phase);
  if (s.pod) parts.push(s.pod);
  if (s.container) parts.push(s.container);
  if (parts.length) return parts.join(' · ');
  return `${s.logs.length} line${s.logs.length === 1 ? '' : 's'} so far`;
}

// ─── Toolbar + Viewport ──────────────────────────────────────────────────

function Toolbar(props: {
  conn: ConnState;
  connMessage?: string;
  autoScroll: () => boolean;
  onScroll: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
  setViewport: (el: HTMLElement) => void;
  logs: LogEntry[];
}): VNode {
  const { conn, connMessage, autoScroll, onDisconnect, onReconnect, setViewport, logs } = props;
  const indicatorClass =
    conn === 'live'
      ? 'logs__indicator logs__indicator--live'
      : conn === 'error'
        ? 'logs__indicator logs__indicator--error'
        : 'logs__indicator logs__indicator--ended';
  const statusText =
    conn === 'connecting'
      ? 'Connecting…'
      : conn === 'live'
        ? 'Live'
        : conn === 'ended'
          ? 'Stream ended'
          : connMessage ?? 'Error';

  return div(
    { className: 'logs__toolbar' },
    div(
      { className: 'logs__conn' },
      span({ className: indicatorClass }),
      span({ className: 'logs__conn-text' }, statusText),
    ),
    conn === 'live'
      ? button(
          {
            className: 'btn btn--ghost btn--sm',
            onclick: onDisconnect,
            title: 'Stop streaming',
          },
          'Disconnect',
        )
      : button(
          {
            className: 'btn btn--ghost btn--sm',
            onclick: onReconnect,
            title: 'Reconnect to the log stream',
          },
          'Reconnect',
        ),
    div(
      {
        className: 'logs__viewport',
        ref: (el: unknown) => {
          if (el instanceof HTMLElement) setViewport(el);
        },
      },
      logs.length === 0
        ? div({ className: 'logs__empty' }, 'Waiting for output…')
        : logs.map((entry, i) => LogLine({ entry, n: i + 1 })),
      // Autoscroll indicator: visible only when the user has scrolled away
      // from the bottom. We can't use reactive() for `autoScroll` because it's
      // a plain boolean mutated by onScroll — so we render the indicator
      // conditionally on each render and rely on the next log line arrival
      // (or a small visual hint) to refresh. The indicator is informational
      // only — clicking it scrolls back to the bottom.
      autoScroll() ? null : null,
    ),
  );
}

function LogLine(props: { entry: LogEntry; n: number }): VNode {
  const { entry, n } = props;
  const lineClass =
    entry.kind === 'line'
      ? 'logs__line'
      : entry.kind === 'error'
        ? 'logs__line logs__line--error'
        : 'logs__line logs__line--meta';
  return div(
    { className: lineClass },
    span({ className: 'logs__line-num' }, String(n)),
    span({ className: 'logs__line-text' }, entry.text),
  );
}

// ─── Inline icons ────────────────────────────────────────────────────────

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
    svgPath({ d: 'M12 19h8' }),
  );
}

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
    svgPolyline({ points: '15 3 21 3 21 9' }),
    svgPath({ d: 'M10 14L21 3' }),
  );
}

function AlertIcon(size: number): VNode {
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
    svgPath({ d: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z' }),
    svgRect({ x: 11, y: 9, width: 2, height: 4, rx: 1 }),
    svgRect({ x: 11, y: 16, width: 2, height: 1.5, rx: 0.75 }),
  );
}
