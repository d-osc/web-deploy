import type {
  V1Deployment,
  V1Service,
  V1Ingress,
} from '@kubernetes/client-node';

export interface AppManifestsInput {
  deploymentId: string;
  projectId: string;
  namespace: string;
  imageTag: string;
  containerPort: number;
  host: string;
  envSecretName?: string;
  /**
   * Per-deploy resource caps applied to the container's
   * `resources.limits` + `resources.requests`. Sourced from the project
   * owner's per-deploy limit (admin override or platform default).
   *
   * `null` means "unlimited" — `resources.limits` for that dimension is
   * OMITTED so the pod can burst above any cap. `resources.requests` always
   * applies (a safe 256Mi / 200m floor when unlimited, or half the cap when
   * finite) so the scheduler still has a meaningful hint to pack pods.
   * Memory in MiB, CPU in millicores.
   */
  memoryMi: number | null;
  cpuM: number | null;
}

const LABELS = (projectId: string, deploymentId: string) => ({
  'app.kubernetes.io/managed-by': 'web-deploy',
  'web-deploy/project-id': projectId,
  'web-deploy/deployment-id': deploymentId,
});

/**
 * Safe `resources.requests` fallback for the unlimited case. Half-of-cap is
 * the right sizing when a cap exists (typical 2x overcommit); when there's no
 * cap we still need a requests hint so the scheduler can pack pods. 256Mi /
 * 200m is a conservative floor that fits typical small web apps while leaving
 * headroom on the node.
 */
const FALLBACK_REQUEST_MEMORY_MI = 256;
const FALLBACK_REQUEST_CPU_M = 200;

/**
 * Build the K8s container `resources` block from per-deploy caps. Each
 * dimension (memory, CPU) is handled independently:
 *
 *   - finite cap → `limits.<dim>` = cap, `requests.<dim>` = cap / 2
 *   - null (unlimited) → `limits.<dim>` omitted, `requests.<dim>` = fallback
 *
 * `limits` is omitted entirely when both dimensions are unlimited (cleaner
 * manifest than `{ limits: {} }`).
 */
function buildResources(memoryMi: number | null, cpuM: number | null): {
  limits?: { memory?: string; cpu?: string };
  requests: { memory: string; cpu: string };
} {
  const limits =
    memoryMi !== null || cpuM !== null
      ? {
          ...(memoryMi !== null ? { memory: `${memoryMi}Mi` } : {}),
          ...(cpuM !== null ? { cpu: `${cpuM}m` } : {}),
        }
      : undefined;
  const requests = {
    memory: `${memoryMi !== null ? Math.round(memoryMi * 0.5) : FALLBACK_REQUEST_MEMORY_MI}Mi`,
    cpu: `${cpuM !== null ? Math.round(cpuM * 0.5) : FALLBACK_REQUEST_CPU_M}m`,
  };
  return limits ? { limits, requests } : { requests };
}

export function createAppDeploymentManifest(input: AppManifestsInput): V1Deployment {
  const labels = LABELS(input.projectId, input.deploymentId);
  const probe = {
    httpGet: {
      path: '/',
      port: input.containerPort,
      scheme: 'HTTP' as const,
    },
    initialDelaySeconds: 5,
    periodSeconds: 10,
    timeoutSeconds: 2,
    failureThreshold: 3,
  };
  return {
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: {
      name: `app-${input.deploymentId}`,
      namespace: input.namespace,
      labels,
    },
    spec: {
      replicas: 1,
      selector: { matchLabels: labels },
      template: {
        metadata: { labels },
        spec: {
          serviceAccountName: 'app-runner',
          containers: [
            {
              name: 'app',
              image: input.imageTag,
              imagePullPolicy: 'Always',
              ports: [{ containerPort: input.containerPort }],
              // Per-deploy resource caps. `limits` enforce hard ceilings (the
              // pod gets OOMKilled or CPU-throttled at this level) and are
              // OMITTED for any dimension whose cap is `null` (= unlimited).
              // `requests` always applies — when capped, it's half the cap
              // (2x overcommit heuristic); when unlimited, it falls back to a
              // safe 256Mi / 200m floor so the scheduler can still pack pods.
              resources: buildResources(input.memoryMi, input.cpuM),
              // k8s considers the pod "ready" only after the readiness probe
              // returns 200, so `ready` actually means "serving traffic" — not
              // just "container started". Liveness restarts the pod if the app
              // stops responding after boot.
              readinessProbe: probe,
              livenessProbe: {
                ...probe,
                // Give the app extra time to boot before we start killing it.
                initialDelaySeconds: 30,
              },
              ...(input.envSecretName
                ? { envFrom: [{ secretRef: { name: input.envSecretName } }] }
                : {}),
            },
          ],
        },
      },
    },
  } as V1Deployment;
}

export function createAppServiceManifest(input: AppManifestsInput): V1Service {
  const labels = LABELS(input.projectId, input.deploymentId);
  return {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: `app-${input.deploymentId}`,
      namespace: input.namespace,
      labels,
    },
    spec: {
      type: 'ClusterIP',
      selector: labels,
      ports: [{ port: 80, targetPort: input.containerPort, protocol: 'TCP' }],
    },
  } as V1Service;
}

// NOTE: Ingress has no `tls:` block and no cert-manager annotation.
// Cloudflare terminates TLS at its edge; traffic inside the cluster is HTTP.
// See infra/k8s/cloudflared.yaml for the Public Hostname rule that maps the
// public hostname → ingress-nginx's ClusterIP Service.
export function createAppIngressManifest(input: AppManifestsInput): V1Ingress {
  const serviceName = `app-${input.deploymentId}`;
  return {
    apiVersion: 'networking.k8s.io/v1',
    kind: 'Ingress',
    metadata: {
      name: `app-${input.deploymentId}`,
      namespace: input.namespace,
      labels: LABELS(input.projectId, input.deploymentId),
    },
    spec: {
      ingressClassName: 'nginx',
      rules: [
        {
          host: input.host,
          http: {
            paths: [
              {
                path: '/',
                pathType: 'Prefix' as const,
                backend: {
                  service: { name: serviceName, port: { number: 80 } },
                },
              },
            ],
          },
        },
      ],
    },
  } as V1Ingress;
}

// ─── Project-stable routing ────────────────────────────────────────────────
//
// Each deployment gets its own ephemeral URL `<deploymentId>.<base>` that dies
// with the deployment. Projects also get a STABLE url `<projectId>.<base>`
// that always points at whichever main-branch deployment is most recent and
// ready. This is what users hand out and put on their README — the per-deploy
// URL is only useful for preview/snapshot deploys.
//
// The stable URL is implemented with two long-lived objects per project:
//
//   - Service `app-<projectId>-stable`: ClusterIP that load-balances to whichever
//     deployment is "current". Its selector is what we patch when a new deploy
//     becomes ready (initially empty = 503 until first deploy).
//   - Ingress `app-<projectId>-stable`: nginx rule that routes
//     `<projectId>.<base>` → the stable Service.
//
// We intentionally do NOT put `web-deploy/deployment-id` on these objects so
// they survive `teardownDeploy(deploymentId)` — they're owned by the project,
// not any one deployment.

const STABLE_LABELS = (projectId: string) => ({
  'app.kubernetes.io/managed-by': 'web-deploy',
  'web-deploy/project-id': projectId,
  'web-deploy/role': 'stable-router',
});

export interface ProjectStableServiceInput {
  projectId: string;
  namespace: string;
  containerPort: number;
}

/**
 * Build the long-lived Service for project-stable routing. Its selector starts
 * EMPTY — no deployment will match — so the Service returns 503 until the
 * first deploy succeeds and `applyProjectStableRouting` patches the selector
 * to include the freshly-ready deployment's labels.
 */
export function createProjectStableServiceManifest(
  input: ProjectStableServiceInput
): V1Service {
  return {
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: `app-${input.projectId}-stable`,
      namespace: input.namespace,
      labels: STABLE_LABELS(input.projectId),
    },
    spec: {
      type: 'ClusterIP',
      // Empty selector = no pods matched = traffic dies. `applyProjectStableRouting`
      // overwrites this with the latest ready deployment's labels.
      selector: {},
      ports: [{ port: 80, targetPort: input.containerPort, protocol: 'TCP' }],
    },
  } as V1Service;
}

export interface ProjectStableIngressInput {
  projectId: string;
  namespace: string;
  host: string;
  /**
   * Custom (user-owned) hostnames to also route to this project's stable
   * Service. Each becomes another `rules[]` entry alongside the default
   * project-stable host. Omitted on the first deploy (no custom domains
   * attached yet); added/removed via `applyCustomDomainsToIngress` in
   * index.ts when the user verifies or removes a custom domain.
   *
   * All hosts point at the same Service (`app-<projectId>-stable`) — nginx
   * routes purely by Host header, so the same backend serves every hostname.
   */
  extraHosts?: string[];
}

/**
 * Build a stable-Ingress rule entry for a single host. Shared between the
 * default project-stable host and any extra custom-domain hosts so the
 * shape stays identical across both paths.
 */
function buildStableRule(projectId: string, host: string) {
  return {
    host,
    http: {
      paths: [
        {
          path: '/',
          pathType: 'Prefix' as const,
          backend: {
            service: { name: `app-${projectId}-stable`, port: { number: 80 } },
          },
        },
      ],
    },
  };
}

export function createProjectStableIngressManifest(
  input: ProjectStableIngressInput
): V1Ingress {
  const rules = [buildStableRule(input.projectId, input.host)];
  for (const h of input.extraHosts ?? []) {
    // Defensive: skip empty/duplicate hosts (caller shouldn't send them,
    // but a stray empty string would produce an invalid rule).
    if (h && !rules.some((r) => r.host === h)) {
      rules.push(buildStableRule(input.projectId, h));
    }
  }
  return {
    apiVersion: 'networking.k8s.io/v1',
    kind: 'Ingress',
    metadata: {
      name: `app-${input.projectId}-stable`,
      namespace: input.namespace,
      labels: STABLE_LABELS(input.projectId),
    },
    spec: {
      ingressClassName: 'nginx',
      rules,
    },
  } as V1Ingress;
}
