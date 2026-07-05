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
  customDomains?: string[];
}

const LABELS = (projectId: string, deploymentId: string) => ({
  'app.kubernetes.io/managed-by': 'web-deploy',
  'web-deploy/project-id': projectId,
  'web-deploy/deployment-id': deploymentId,
});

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

export function createAppIngressManifest(input: AppManifestsInput): V1Ingress {
  const serviceName = `app-${input.deploymentId}`;
  const rules = [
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
  ];
  for (const h of input.customDomains ?? []) {
    rules.push({
      host: h,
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
    });
  }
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
      rules,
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
}

export function createProjectStableIngressManifest(
  input: ProjectStableIngressInput
): V1Ingress {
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
      rules: [
        {
          host: input.host,
          http: {
            paths: [
              {
                path: '/',
                pathType: 'Prefix' as const,
                backend: {
                  service: { name: `app-${input.projectId}-stable`, port: { number: 80 } },
                },
              },
            ],
          },
        },
      ],
    },
  } as V1Ingress;
}
