import {
  KubeConfig,
  CoreV1Api,
  AppsV1Api,
  Log,
  type V1Pod,
} from '@kubernetes/client-node';
import { Writable } from 'node:stream';

let kubeConfig: KubeConfig | null = null;
let coreApi: CoreV1Api | null = null;
let appsApi: AppsV1Api | null = null;
let logHelper: Log | null = null;

function load(): KubeConfig {
  if (kubeConfig) return kubeConfig;
  kubeConfig = new KubeConfig();
  kubeConfig.loadFromDefault();
  coreApi = kubeConfig.makeApiClient(CoreV1Api);
  appsApi = kubeConfig.makeApiClient(AppsV1Api);
  logHelper = new Log(kubeConfig);
  return kubeConfig;
}

function core(): CoreV1Api {
  load();
  return coreApi!;
}

function apps(): AppsV1Api {
  load();
  return appsApi!;
}

function log(): Log {
  load();
  return logHelper!;
}

async function findPod(
  namespace: string,
  labelSelector: string
): Promise<V1Pod | null> {
  const res = await core().listNamespacedPod({
    namespace,
    labelSelector,
  });
  const pods = res.items ?? [];
  if (pods.length === 0) return null;
  return (
    pods.find((p) => p.status?.phase === 'Running') ?? pods[0] ?? null
  );
}

export async function findBuildPodName(
  namespace: string,
  jobName: string
): Promise<string | null> {
  const pod = await findPod(namespace, `job-name=${jobName}`);
  return pod?.metadata?.name ?? null;
}

/**
 * Resolve the best container to stream logs from for a build job's pod. We
 * prefer the main 'kaniko' container when it has run at all (running or
 * terminated), but fall back to whichever init container has run if kaniko
 * hasn't started yet. This is essential for debugging init-container
 * failures (the most common being curl/unzip missing in alpine when the
 * user uploaded a zip) — without this fallback the dashboard just shows
 * "PodInitializing" forever and the actual failure cause is invisible.
 *
 * Returns null only when no pod exists for the job. If the pod exists but
 * nothing has run yet (rare race), we still return kaniko and rely on
 * streamPodLogs' probe-retry to wait.
 */
export async function findBuildLogTarget(
  namespace: string,
  jobName: string
): Promise<{ podName: string; container: string } | null> {
  const pod = await findPod(namespace, `job-name=${jobName}`);
  const podName = pod?.metadata?.name;
  if (!podName) return null;

  const initStatuses = pod?.status?.initContainerStatuses ?? [];
  const statuses = pod?.status?.containerStatuses ?? [];

  // Prefer 'kaniko' when it has ever run — that's where the build logs live.
  const kaniko = statuses.find((s) => s.name === 'kaniko');
  if (kaniko?.state?.running || kaniko?.state?.terminated) {
    return { podName, container: 'kaniko' };
  }

  // Kaniko hasn't started — surface whichever init container has produced
  // output. Terminated init containers (failed or completed) have logs
  // available immediately; running ones stream live.
  for (const init of initStatuses) {
    if (init.state?.running || init.state?.terminated) {
      return { podName, container: init.name };
    }
  }

  // Nothing has run yet (pod freshly scheduled, containers still pulling).
  // Fall through to kaniko — streamPodLogs' probe will retry until the
  // container is reachable, then the follow stream takes over.
  return { podName, container: 'kaniko' };
}

export async function findAppPodName(
  namespace: string,
  deploymentName: string
): Promise<string | null> {
  const deployment = await apps().readNamespacedDeployment({
    name: deploymentName,
    namespace,
  });
  const selectors = deployment.spec?.selector?.matchLabels ?? {};
  const labelSelector = Object.entries(selectors)
    .map(([k, v]) => `${k}=${v}`)
    .join(',');
  if (!labelSelector) return null;
  const pod = await findPod(namespace, labelSelector);
  return pod?.metadata?.name ?? null;
}

export interface StreamPodLogsOptions {
  namespace: string;
  podName: string;
  container: string;
  follow?: boolean;
  tailLines?: number;
  previous?: boolean;
  onLine: (line: string) => void;
  onError?: (err: Error) => void;
  onEnd?: () => void;
}

export async function streamPodLogs(
  opts: StreamPodLogsOptions
): Promise<{ cancel: () => void }> {
  // Probe first with a tiny non-following request. The Log.log() helper
  // throws a generic "Error occurred in log request" ApiException with
  // body=undefined for any non-200 status, swallowing the actual k8s error
  // message. CoreV1Api.readNamespacedPodLog parses the V1Status body, so its
  // thrown error carries the real reason (PodInitializing, container not
  // found, etc.) — far more useful for the dashboard to display. We pass
  // tailLines=1 so the probe is cheap; the follow stream below carries the
  // real tailLines value for the actual history.
  //
  // If the container is still starting (PodInitializing/ContainerCreating),
  // k8s returns 400 "is waiting to start" — that's transient, not a real
  // failure. We retry with backoff until the container is ready (or until
  // the deadline) so the dashboard can connect immediately after pressing
  // Deploy without seeing a confusing error flash before logs arrive.
  const TRANSIENT_RE = /PodInitializing|ContainerCreating|waiting to start/i;
  const POLL_INTERVAL_MS = 1000;
  const MAX_WAIT_MS = 180_000; // 3 min — image pulls on slow networks can take a while
  const startedAt = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await core().readNamespacedPodLog({
        name: opts.podName,
        namespace: opts.namespace,
        container: opts.container,
        tailLines: 1,
        previous: opts.previous ?? false,
      });
      break; // probe succeeded — container is ready, proceed to follow
    } catch (err) {
      const e = err as { body?: { message?: string }; message?: string };
      const msg = e?.body?.message ?? e?.message ?? String(err);
      if (TRANSIENT_RE.test(msg) && Date.now() - startedAt < MAX_WAIT_MS) {
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        continue;
      }
      throw new Error(msg);
    }
  }

  // No follow requested — the probe above confirmed logs are reachable but
  // we have no history to emit. (Caller should pass follow=true to get
  // content; this branch mostly exists for parity with the old API.)
  if (!opts.follow) {
    opts.onEnd?.();
    return { cancel: () => {} };
  }

  let buffer = '';
  const sink = new Writable({
    write(chunk: Buffer, _enc, callback) {
      buffer += chunk.toString();
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        opts.onLine(line);
      }
      callback();
    },
    final(callback) {
      if (buffer.length > 0) opts.onLine(buffer);
      buffer = '';
      opts.onEnd?.();
      callback();
    },
  });
  sink.on('error', (err: Error) => opts.onError?.(err));

  const abort = await log().log(
    opts.namespace,
    opts.podName,
    opts.container,
    sink,
    {
      follow: true,
      previous: opts.previous ?? false,
      tailLines: opts.tailLines,
    }
  );

  return {
    cancel: () => abort.abort(),
  };
}
