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
