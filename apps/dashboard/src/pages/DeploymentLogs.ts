import { div, h2, p, button, span } from '@elitjs/el';
import { createState, reactive, effect } from '@elitjs/state';
import type { RouteParams } from '@elitjs/router';
import { router } from '../router.ts';
import { api } from '../api/client.ts';
import { getToken } from '../state/auth.ts';
import type { Deployment } from '@web-deploy/shared-types';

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
    { className: 'container' },
    reactive(state, (s) => {
      if (s.kind === 'loading') {
        return div(p({ className: 'muted' }, 'Loading deployment...'));
      }
      if (s.kind === 'error') {
        return div(p({ className: 'form__error' }, s.message));
      }
      const indicatorClass =
        s.conn === 'live'
          ? 'logs__indicator logs__indicator--live'
          : s.conn === 'error'
            ? 'logs__indicator logs__indicator--error'
            : 'logs__indicator logs__indicator--ended';
      const statusText =
        s.conn === 'connecting'
          ? 'Connecting...'
          : s.conn === 'live'
            ? 'Live'
            : s.conn === 'ended'
              ? 'Stream ended'
              : s.connMessage ?? 'Error';
      return div(
        { className: 'logs' },
        div(
          { className: 'logs__header' },
          div(
            h2({ className: 'logs__title' }, `Logs — ${s.deployment.framework}`),
            div(
              { className: 'logs__meta' },
              span({ className: indicatorClass }),
              statusText
            )
          ),
          div(
            button(
              {
                className: 'btn',
                onclick: () =>
                  router.push(`/projects/${s.deployment.projectId}`),
              },
              'Back'
            ),
            s.conn === 'live'
              ? button(
                  { className: 'btn', onclick: onDisconnect },
                  'Disconnect'
                )
              : button({ className: 'btn', onclick: onReconnect }, 'Reconnect')
          )
        ),
        // Surface the recorded failure reason up top so the user sees *why*
        // logs are empty / stream ended. Without this, a deployment that
        // failed before a pod existed (cluster unreachable, image pull
        // error caught at trigger time, etc.) shows nothing useful in the
        // log viewport.
        s.deployment.errorMessage
          ? div(
              { className: 'logs__line logs__line--error' },
              s.deployment.errorMessage
            )
          : null,
        div(
          {
            className: 'logs__viewport',
            ref: (el: unknown) => {
              if (el instanceof HTMLElement) {
                viewportEl = el;
                el.addEventListener('scroll', onScroll);
                queueMicrotask(() =>
                  el.scrollTo({ top: el.scrollHeight })
                );
              }
            },
          },
          ...s.logs.map((entry) =>
            div(
              {
                className:
                  entry.kind === 'line'
                    ? 'logs__line'
                    : entry.kind === 'error'
                      ? 'logs__line logs__line--error'
                      : 'logs__line logs__line--meta',
              },
              entry.text
            )
          )
        )
      );
    })
  );
}
