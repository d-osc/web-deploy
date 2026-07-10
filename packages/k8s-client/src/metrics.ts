import { KubeConfig, Metrics } from '@kubernetes/client-node';

/**
 * Per-pod resource snapshot from metrics-server.
 *
 * `projectId` / `deploymentId` come from the pod's labels
 * (`web-deploy/project-id`, `web-deploy/deployment-id`) — every app pod has
 * them stamped at deploy time (see deploy-orchestrator/manifests.ts).
 *
 * Units are already normalised here so callers don't have to parse k8s
 * quantities: `memoryBytes` is plain bytes, `cpuCentiCores` is hundredths of
 * a core (1 full core = 100). Centicores rather than millicores because the
 * UI displays CPU as `1.23` cores — multiplying by 0.01 in JS is cleaner than
 * the equivalent on the millicore representation.
 */
export interface PodMetricSnapshot {
  projectId: string;
  deploymentId: string;
  memoryBytes: number;
  cpuCentiCores: number;
}

let kubeConfig: KubeConfig | null = null;
let metricsClient: Metrics | null = null;

function load(): Metrics {
  if (metricsClient) return metricsClient;
  kubeConfig = new KubeConfig();
  kubeConfig.loadFromDefault();
  metricsClient = new Metrics(kubeConfig);
  return metricsClient;
}

/**
 * Snapshot every app pod's current memory + CPU usage in one namespace.
 *
 * Reads the namespace's PodMetrics list (one HTTP round-trip — metrics-server
 * aggregates per-namespace, not per-pod) and joins each entry with its labels
 * via a parallel CoreV1Api list. The join is necessary because metrics-server
 * doesn't surface pod labels in its response — only names.
 *
 * Pods without our `web-deploy/project-id` label are skipped (shouldn't exist
 * in the apps namespace but defensive). Pods whose metrics-server has no data
 * for yet (just-started, recently-restarted metrics-server, scraping lag) are
 * simply absent from the list — they contribute 0 implicitly.
 *
 * Throws on transport errors so the per-user/per-namespace scraper can catch
 * + log + keep the loop alive. A metrics-server outage shouldn't crash the
 * control plane.
 */
export async function listAppPodMetrics(
  namespace: string
): Promise<PodMetricSnapshot[]> {
  const m = load();
  const list = await m.getPodMetrics(namespace);
  const items = list.items ?? [];
  if (items.length === 0) return [];

  // metrics-server doesn't return labels; fetch them from the pod list. We
  // could avoid this by trusting the `web-deploy/deployment-id` annotation
  // on PodMetrics, but that's not actually exposed — labels live on the Pod,
  // not PodMetrics. One extra list call is cheap.
  // Lazy import to avoid a circular dep at module load time.
  const { CoreV1Api } = await import('@kubernetes/client-node');
  if (!kubeConfig) load();
  const coreApi = kubeConfig!.makeApiClient(CoreV1Api);
  const podList = await coreAppPodList(coreApi, namespace);
  const labelsByPodName = new Map<string, { projectId?: string; deploymentId?: string }>();
  for (const pod of podList) {
    const name = pod.metadata?.name;
    if (!name) continue;
    const labels = pod.metadata?.labels ?? {};
    labelsByPodName.set(name, {
      projectId: labels['web-deploy/project-id'],
      deploymentId: labels['web-deploy/deployment-id'],
    });
  }

  const out: PodMetricSnapshot[] = [];
  for (const item of items) {
    const podName = item.metadata?.name;
    if (!podName) continue;
    const labels = labelsByPodName.get(podName);
    if (!labels?.projectId) continue; // not one of ours
    // Sum across containers — single-container pods are the norm but a pod
    // could theoretically have sidecars in the future. metrics-server reports
    // per-container; we want the pod total.
    let memBytes = 0;
    let cpuCenti = 0;
    for (const c of item.containers ?? []) {
      memBytes += parseMemoryToBytes(c.usage?.memory ?? '0');
      cpuCenti += parseCpuToCentiCores(c.usage?.cpu ?? '0');
    }
    out.push({
      projectId: labels.projectId,
      deploymentId: labels.deploymentId ?? '',
      memoryBytes: memBytes,
      cpuCentiCores: cpuCenti,
    });
  }
  return out;
}

/**
 * Thin wrapper around `coreApi.listNamespacedPod` so we can swallow the
 * `@kubernetes/client-node` v1.x response shape difference (some versions
 * return the list directly, others wrap it). Keeps the callsite tidy.
 */
async function coreAppPodList(
  coreApi: import('@kubernetes/client-node').CoreV1Api,
  namespace: string
): Promise<Array<import('@kubernetes/client-node').V1Pod>> {
  const res = await coreApi.listNamespacedPod({ namespace });
  // v1.x returns the V1PodList directly from this call shape.
  return (res as unknown as { items?: import('@kubernetes/client-node').V1Pod[] }).items ?? [];
}

/**
 * Parse a k8s resource quantity into bytes.
 *
 * metrics-server typically reports memory as `<n>Ki` (kibibytes), but the
 * broader k8s quantity format also allows suffixes: `K/M/G` (SI, decimal),
 * `Ki/Mi/Gi/Ti/Pi/Ei` (binary), or plain bytes. We handle the common cases;
 * exotic suffixes (`E`, `Ei`) parse too because the regex captures the suffix
 * and the binary/SI branches cover all realistic metric-server output.
 *
 * Returns 0 for the empty string / unparseable input rather than throwing —
 * a malformed metrics entry shouldn't crash the snapshot.
 */
export function parseMemoryToBytes(q: string): number {
  if (!q) return 0;
  const match = /^(\d+(?:\.\d+)?)\s*([KMGTPE]i?|ki)?$/i.exec(q.trim());
  if (!match || match[1] === undefined) return 0;
  const value = parseFloat(match[1]);
  const suffix = (match[2] ?? '').toLowerCase();
  const factors: Record<string, number> = {
    '': 1,
    ki: 1024,
    mi: 1024 ** 2,
    gi: 1024 ** 3,
    ti: 1024 ** 4,
    pi: 1024 ** 5,
    ei: 1024 ** 6,
    k: 1000,
    m: 1000 ** 2,
    g: 1000 ** 3,
    t: 1000 ** 4,
    p: 1000 ** 5,
    e: 1000 ** 6,
  };
  const factor = factors[suffix] ?? 1;
  return Math.floor(value * factor);
}

/**
 * Parse a k8s CPU quantity into centicores (1/100 of a core).
 *
 * metrics-server typically reports CPU as one of:
 *   - `<n>`    whole cores (e.g. `'1'`, `'0.5'`)
 *   - `<n>m`   millicores (e.g. `'500m'` = 0.5 core)
 *   - `<n>n`   nanocores  (e.g. `'6095953n'` ≈ 6 millicores — common for
 *               small / idle pods where metrics-server prefers the finer
 *               unit to avoid rounding to 0)
 *   - `<n>u`   microcores (rare; same motivation as `n` but coarser)
 *
 * Centicores rather than millicores because the UI displays CPU as
 * `<cores>.<centicores>` (e.g. `1.23`); a single integer divide is cleaner
 * there than juggling millicore string formatting.
 *
 * BUGFIX: previously this only handled `m` + bare-number, so a nanocores
 * value like `'6095953n'` slipped through `parseFloat` → treated as
 * 6,095,953 whole cores → 6 billion millicores on the dashboard. We now
 * strip + convert all four suffixes explicitly.
 */
export function parseCpuToCentiCores(q: string): number {
  if (!q) return 0;
  const trimmed = q.trim();
  // Strip any trailing unit suffix and convert based on it. parseInt /
  // parseFloat both ignore non-numeric trailing chars, so we explicitly
  // branch on the suffix rather than relying on the parser's leniency.
  if (trimmed.endsWith('n')) {
    // nanocores → centicores: 1 centicore = 10,000,000 nanocores.
    const nanos = parseInt(trimmed.slice(0, -1), 10);
    return Number.isNaN(nanos) ? 0 : Math.round(nanos / 10_000_000);
  }
  if (trimmed.endsWith('u')) {
    // microcores → centicores: 1 centicore = 10,000 microcores.
    const micros = parseInt(trimmed.slice(0, -1), 10);
    return Number.isNaN(micros) ? 0 : Math.round(micros / 10_000);
  }
  if (trimmed.endsWith('m')) {
    // millicores → centicores: 1 centicore = 10 millicores.
    const millicores = parseInt(trimmed.slice(0, -1), 10);
    return Number.isNaN(millicores) ? 0 : Math.round(millicores / 10);
  }
  // Bare number = whole cores. Allow decimals (e.g. `'0.5'`).
  const cores = parseFloat(trimmed);
  return Number.isNaN(cores) ? 0 : Math.round(cores * 100);
}
