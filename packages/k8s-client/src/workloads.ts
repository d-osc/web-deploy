import {
  KubeConfig,
  AppsV1Api,
  CoreV1Api,
  NetworkingV1Api,
  type V1Deployment,
  type V1Service,
  type V1Ingress,
  type V1Secret,
  type V1DeploymentStatus,
  type V1Endpoints,
} from '@kubernetes/client-node';

let kubeConfig: KubeConfig | null = null;
let appsApi: AppsV1Api | null = null;
let coreApi: CoreV1Api | null = null;
let networkingApi: NetworkingV1Api | null = null;

function load(): KubeConfig {
  if (kubeConfig) return kubeConfig;
  kubeConfig = new KubeConfig();
  kubeConfig.loadFromDefault();
  appsApi = kubeConfig.makeApiClient(AppsV1Api);
  coreApi = kubeConfig.makeApiClient(CoreV1Api);
  networkingApi = kubeConfig.makeApiClient(NetworkingV1Api);
  return kubeConfig;
}

function apps(): AppsV1Api {
  load();
  return appsApi!;
}

function core(): CoreV1Api {
  load();
  return coreApi!;
}

function networking(): NetworkingV1Api {
  load();
  return networkingApi!;
}

function isNotFound(err: unknown): boolean {
  const code = (err as { code?: number; statusCode?: number }).code
    ?? (err as { statusCode?: number }).statusCode;
  return code === 404;
}

export async function createDeployment(
  namespace: string,
  deployment: V1Deployment
): Promise<V1Deployment> {
  return apps().createNamespacedDeployment({ namespace, body: deployment });
}

export async function getDeployment(
  namespace: string,
  name: string
): Promise<V1Deployment | null> {
  try {
    return await apps().readNamespacedDeployment({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

export async function deleteDeployment(namespace: string, name: string): Promise<void> {
  try {
    await apps().deleteNamespacedDeployment({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
}

/**
 * Strategic merge patch on a Deployment. Used by `restartDeployment` to
 * bump the pod-template annotation (the kubectl rollout restart trick);
 * kept generic so future callers can patch other fields without a new
 * helper per shape.
 *
 * The kubernetes-client-node SDK defaults to strategic-merge-patch when
 * the body is a plain object — that's what `kubectl patch` uses too, and
 * it knows how to merge list fields (containers, labels) intelligently
 * rather than replacing them wholesale (which json-merge-patch would do).
 */
export async function patchDeployment(
  namespace: string,
  name: string,
  patch: object
): Promise<V1Deployment> {
  return apps().patchNamespacedDeployment({ name, namespace, body: patch });
}

/**
 * Restart a Deployment by stamping a `restartedAt` annotation on its pod
 * template. The Deployment controller sees a template change and rolls out
 * fresh pods, which is what `kubectl rollout restart` does under the hood.
 *
 * Used by the custom-domain re-probe flow to force cloudflared to re-pull
 * its Public Hostname rules from CF's control plane when a request is
 * hitting Error 1033 (stale connector config).
 */
export async function restartDeployment(namespace: string, name: string): Promise<void> {
  await patchDeployment(namespace, name, {
    spec: {
      template: {
        metadata: {
          annotations: {
            'kubectl.kubernetes.io/restartedAt': new Date().toISOString(),
          },
        },
      },
    },
  });
}

export interface DeploymentStatusSnapshot {
  readyReplicas: number;
  availableReplicas: number;
  updatedReplicas: number;
  ready: boolean;
  /**
   * True when pods are in a definitively-failed state (CrashLoopBackOff, image
   * pull failure, or container restarting repeatedly). When set, callers should
   * transition the deployment to `failed` instead of waiting for the timeout.
   */
  failed: boolean;
  /** Human-readable reason extracted from pod/container status, when failed. */
  failureReason: string | null;
}

function snapshotFromStatus(status: V1DeploymentStatus | undefined): DeploymentStatusSnapshot {
  const ready = status?.readyReplicas ?? 0;
  const updated = status?.updatedReplicas ?? 0;
  const desired = status?.replicas ?? 1;
  return {
    readyReplicas: ready,
    availableReplicas: status?.availableReplicas ?? 0,
    updatedReplicas: updated,
    ready: ready > 0 && updated === desired,
    failed: false,
    failureReason: null,
  };
}

/**
 * Inspect pods owned by a Deployment to detect a definitively-failed rollout
 * before the deploy timeout fires. Returns `{failed, reason}` — never throws.
 * A pod is considered failed when:
 *   - any container's `waiting.reason` is `CrashLoopBackOff`, `ImagePullBackOff`,
 *     `ErrImagePull`, or `CreateContainerConfigError`
 *   - any container has restarted 5+ times (transient glitch vs. persistent crash)
 */
async function detectPodFailure(
  namespace: string,
  deploymentName: string
): Promise<{ failed: boolean; reason: string | null }> {
  try {
    // Deployment name is `app-<deploymentId>`; the pod template labels use
    // `web-deploy/deployment-id=<deploymentId>`. Strip the prefix to build
    // the selector.
    const deploymentId = deploymentName.startsWith('app-')
      ? deploymentName.slice(4)
      : deploymentName;
    const labelSelector = `web-deploy/deployment-id=${deploymentId}`;
    const podList = await core().listNamespacedPod({
      namespace,
      labelSelector,
    });
    const fatalReasons = new Set([
      'CrashLoopBackOff',
      'ImagePullBackOff',
      'ErrImagePull',
      'CreateContainerConfigError',
      'InvalidImageName',
      'CreateContainerError',
      'RunContainerError',
      'ContainerCannotRun',
    ]);
    for (const pod of podList.items) {
      const statuses = [
        ...(pod.status?.containerStatuses ?? []),
        ...(pod.status?.initContainerStatuses ?? []),
      ];
      for (const cs of statuses) {
        const waiting = cs.state?.waiting;
        if (waiting?.reason && fatalReasons.has(waiting.reason)) {
          return {
            failed: true,
            reason: `${waiting.reason}: ${waiting.message ?? 'no message'}`,
          };
        }
        if ((cs.restartCount ?? 0) >= 5) {
          return {
            failed: true,
            reason: `Container restarted ${cs.restartCount} times (last state: ${cs.lastState?.terminated?.reason ?? 'unknown'})`,
          };
        }
      }
    }
    return { failed: false, reason: null };
  } catch (err) {
    console.error(`[k8s-client] detectPodFailure for ${deploymentName}:`, err);
    return { failed: false, reason: null };
  }
}

export async function getDeploymentStatus(
  namespace: string,
  name: string
): Promise<DeploymentStatusSnapshot | null> {
  const deployment = await getDeployment(namespace, name);
  if (!deployment) return null;
  const snapshot = snapshotFromStatus(deployment.status);
  // Only spend a pod-list API call when the Deployment isn't already ready.
  // Once ready, pods are healthy by definition.
  if (!snapshot.ready) {
    const podFailure = await detectPodFailure(namespace, name);
    if (podFailure.failed) {
      snapshot.failed = true;
      snapshot.failureReason = podFailure.reason;
    }
  }
  return snapshot;
}

export async function createService(
  namespace: string,
  service: V1Service
): Promise<V1Service> {
  return core().createNamespacedService({ namespace, body: service });
}

export async function getService(
  namespace: string,
  name: string
): Promise<V1Service | null> {
  try {
    return await core().readNamespacedService({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/**
 * Count the ready (passing readiness) endpoints backing a Service. Returns
 * { ready, total } where `total` is all addresses (ready + not ready) and
 * `ready` is the subset that's reported Ready by k8s.
 *
 * Used by the custom-domain diagnose flow to distinguish "Ingress rule
 * exists but the app Service has zero ready pods" (the most common cause
 * of HTTP 503 from ingress-nginx) from "Ingress rule itself is missing".
 *
 * Returns null when the Endpoints object doesn't exist (which usually
 * means the Service doesn't select any pods — different from "exists but
 * empty"). Caller treats both as "no ready endpoints".
 */
export async function getServiceEndpoints(
  namespace: string,
  name: string
): Promise<{ ready: number; total: number } | null> {
  let ep: V1Endpoints | null;
  try {
    ep = await core().readNamespacedEndpoints({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
  let ready = 0;
  let total = 0;
  for (const subset of ep.subsets ?? []) {
    total += (subset.addresses ?? []).length + (subset.notReadyAddresses ?? []).length;
    ready += (subset.addresses ?? []).length;
  }
  return { ready, total };
}

export async function replaceService(
  namespace: string,
  name: string,
  service: V1Service
): Promise<V1Service> {
  return core().replaceNamespacedService({ name, namespace, body: service });
}

export async function deleteService(namespace: string, name: string): Promise<void> {
  try {
    await core().deleteNamespacedService({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
}

export async function createIngress(
  namespace: string,
  ingress: V1Ingress
): Promise<V1Ingress> {
  return networking().createNamespacedIngress({ namespace, body: ingress });
}

export async function getIngress(
  namespace: string,
  name: string
): Promise<V1Ingress | null> {
  try {
    return await networking().readNamespacedIngress({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/**
 * Full replace of an Ingress object — PUT semantics, same as `replaceService`.
 * Used by custom-domain provisioning to read-modify-write the rules[] array
 * (add/remove hostname entries) without recreating the whole Ingress.
 */
export async function replaceIngress(
  namespace: string,
  name: string,
  ingress: V1Ingress
): Promise<V1Ingress> {
  return networking().replaceNamespacedIngress({ name, namespace, body: ingress });
}

export async function deleteIngress(namespace: string, name: string): Promise<void> {
  try {
    await networking().deleteNamespacedIngress({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
}

export async function createSecret(
  namespace: string,
  secret: V1Secret
): Promise<V1Secret> {
  return core().createNamespacedSecret({ namespace, body: secret });
}

/**
 * Read a Secret by name. Returns null on 404 (idempotent check pattern, same
 * as getService/getIngress). Used by per-user cloudflared Deployment setup
 * to detect whether the `cloudflared-token-{userIdShort}` Secret already
 * exists before deciding to create-or-replace.
 */
export async function getSecret(
  namespace: string,
  name: string
): Promise<V1Secret | null> {
  try {
    return await core().readNamespacedSecret({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/**
 * Full replace of a Secret — PUT semantics, same as `replaceService`.
 * Reads body.fieldType from the caller; `stringData` is preferred over
 * `data` because it accepts plain strings (the kubernetes-client library
 * base64-encodes on the wire).
 */
export async function replaceSecret(
  namespace: string,
  name: string,
  secret: V1Secret
): Promise<V1Secret> {
  return core().replaceNamespacedSecret({ name, namespace, body: secret });
}

export async function deleteSecret(namespace: string, name: string): Promise<void> {
  try {
    await core().deleteNamespacedSecret({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
}
