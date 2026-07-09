import type {
  WebSocketEndpointConfig,
  WebSocketEndpointContext,
} from '@elitjs/server';
import { resolveAuthFromToken } from '../auth/auth-context.ts';
import { config } from '../config.ts';
import { getDeployment } from '../db/deployments.ts';
import {
  findAppPodName,
  findBuildLogTarget,
  streamPodLogs,
} from '@web-deploy/k8s-client';

const BUILD_NAMESPACE = process.env.BUILD_NAMESPACE ?? 'web-deploy-build';
const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';

type Phase = 'build' | 'app';

interface ResolveResult {
  phase: Phase;
  namespace: string;
  podName: string;
  container: string;
}

async function resolveTarget(
  deploymentId: string
): Promise<ResolveResult | null> {
  const deployment = await getDeployment(deploymentId);
  if (!deployment) return null;

  if (deployment.k8sDeployment) {
    const pod = await findAppPodName(APPS_NAMESPACE, deployment.k8sDeployment);
    if (pod) {
      return {
        phase: 'app',
        namespace: APPS_NAMESPACE,
        podName: pod,
        container: 'app',
      };
    }
  }

  if (deployment.jobName) {
    const target = await findBuildLogTarget(BUILD_NAMESPACE, deployment.jobName);
    if (target) {
      return {
        phase: 'build',
        namespace: BUILD_NAMESPACE,
        podName: target.podName,
        container: target.container,
      };
    }
  }

  return null;
}

async function handleConnection(
  ws: { readyState: number; send: (data: string) => void; on: (ev: string, cb: () => void) => void; close?: (code?: number, reason?: string) => void },
  deploymentId: string
): Promise<void> {
  const send = (obj: unknown) => {
    if (ws.readyState === 1 /* OPEN */) ws.send(JSON.stringify(obj));
  };

  let cancelled = false;
  let cancel: (() => void) | null = null;

  const target = await resolveTarget(deploymentId);
  if (!target) {
    send({ type: 'error', message: 'No live pod found for this deployment.' });
    send({ type: 'end' });
    return;
  }

  send({
    type: 'start',
    phase: target.phase,
    pod: target.podName,
    namespace: target.namespace,
    container: target.container,
  });

  try {
    const ctrl = await streamPodLogs({
      namespace: target.namespace,
      podName: target.podName,
      container: target.container,
      follow: true,
      tailLines: 500,
      onLine: (line) => send({ type: 'line', line }),
      onEnd: () => {
        if (cancelled) return;
        send({ type: 'end' });
      },
      onError: (err) => {
        if (cancelled) return;
        send({ type: 'error', message: err.message });
      },
    });
    cancel = ctrl.cancel;
  } catch (err) {
    send({ type: 'error', message: (err as Error).message });
    return;
  }

  const onClose = () => {
    cancelled = true;
    cancel?.();
  };
  ws.on('close', onClose);
  ws.on('error', onClose);
}

export const logsStreamEndpoints: WebSocketEndpointConfig[] = [
  {
    path: '/api/logs/stream',
    handler: async (ctx: WebSocketEndpointContext) => {
      const { ws, query } = ctx;
      const wsObj = ws as unknown as {
        readyState: number;
        send: (data: string) => void;
        close: (code?: number, reason?: string) => void;
        on: (ev: string, cb: () => void) => void;
      };
      const token = typeof query.token === 'string' ? query.token : '';
      const deploymentId =
        typeof query.deploymentId === 'string' ? query.deploymentId : '';

      if (!token) {
        if (wsObj.readyState === 1 /* OPEN */) {
          wsObj.send(JSON.stringify({ type: 'error', message: 'Unauthorized' }));
          wsObj.close(1008, 'unauthorized');
        }
        return;
      }
      // Shared with HTTP auth middleware: accepts both `wdp_...` PATs and
      // `eyJ...` JWTs, resolves to a user + optional PAT (for scope checks).
      const resolved = await resolveAuthFromToken(token, config.jwtSecret);
      if (!resolved) {
        if (wsObj.readyState === 1 /* OPEN */) {
          wsObj.send(JSON.stringify({ type: 'error', message: 'Unauthorized' }));
          wsObj.close(1008, 'unauthorized');
        }
        return;
      }
      // PATs must hold the `read` scope to stream logs. JWTs (interactive
      // dashboard sessions) bypass — pat is null when the caller presented
      // a JWT rather than a PAT.
      if (resolved.pat && !resolved.pat.scopes.includes('read')) {
        if (wsObj.readyState === 1 /* OPEN */) {
          wsObj.send(
            JSON.stringify({
              type: 'error',
              message: `insufficient_scope: required 'read', held [${resolved.pat.scopes.join(', ')}]`,
            })
          );
          wsObj.close(1008, 'insufficient_scope');
        }
        return;
      }
      if (!deploymentId) {
        if (wsObj.readyState === 1 /* OPEN */) {
          wsObj.send(
            JSON.stringify({ type: 'error', message: 'Missing deploymentId' })
          );
          wsObj.close(1008, 'bad request');
        }
        return;
      }

      await handleConnection(wsObj, deploymentId);
    },
  },
];
