import {
  createDeployment,
  createService,
  createIngress,
  createSecret,
  deleteDeployment,
  deleteService,
  deleteIngress,
  deleteSecret,
  type V1Secret,
} from '@web-deploy/k8s-client';
import {
  createAppDeploymentManifest,
  createAppServiceManifest,
  createAppIngressManifest,
} from './manifests.ts';

const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';
const APPS_BASE_DOMAIN = process.env.APPS_BASE_DOMAIN ?? '127.0.0.1.sslip.io';

/**
 * Per-framework container port. Only legacy static-output frameworks (static,
 * vite, elit) used port 80 (nginx). Everything else — including the new
 * `auto`/empty framework and the next framework — listens on 4000.
 *
 * Frameworks not in this map (typos, future additions) fall back to 4000
 * rather than 400-ing, since the universal engine Dockerfile always exposes
 * 4000 and we want unknown frameworks to deploy successfully.
 */
const FRAMEWORK_PORT: Record<string, number> = {
  static: 80,
  vite: 80,
  elit: 80,
  next: 4000,
  auto: 4000,
};
const DEFAULT_CONTAINER_PORT = 4000;

export interface StartDeployInput {
  deploymentId: string;
  projectId: string;
  framework: string;
  imageTag: string;
  envVars?: Record<string, string>;
  customDomains?: string[];
  /** Override the default `<deploymentId>.<base>` host (e.g., for pr-<num> previews). */
  hostname?: string;
}

export interface StartDeployResult {
  namespace: string;
  k8sDeployment: string;
  host: string;
  url: string;
}

function frameworkPort(framework: string): number {
  // Unknown/empty framework resolves to the default (4000) — matches what
  // the universal engine Dockerfile in build-orchestrator exposes.
  const port = FRAMEWORK_PORT[framework];
  return port ?? DEFAULT_CONTAINER_PORT;
}

function buildHost(deploymentId: string, hostname?: string): string {
  if (hostname) return `${hostname}.${APPS_BASE_DOMAIN}`;
  return `${deploymentId}.${APPS_BASE_DOMAIN}`;
}

function buildEnvSecret(deploymentId: string, envVars: Record<string, string>): V1Secret {
  return {
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: {
      name: `env-app-${deploymentId}`,
      namespace: APPS_NAMESPACE,
    },
    type: 'Opaque',
    stringData: envVars,
  } as V1Secret;
}

export async function startDeploy(input: StartDeployInput): Promise<StartDeployResult> {
  const containerPort = frameworkPort(input.framework);
  const host = buildHost(input.deploymentId, input.hostname);
  const envVars = input.envVars ?? {};
  const hasEnv = Object.keys(envVars).length > 0;
  const envSecretName = hasEnv ? `env-app-${input.deploymentId}` : undefined;
  const manifestsInput = {
    deploymentId: input.deploymentId,
    projectId: input.projectId,
    namespace: APPS_NAMESPACE,
    imageTag: input.imageTag,
    containerPort,
    host,
    envSecretName,
    customDomains: input.customDomains ?? [],
  };

  // Drop any previous objects so re-deploys don't 409 on Ingress name collision.
  await teardownDeploy(input.deploymentId);

  if (hasEnv) {
    try {
      await createSecret(APPS_NAMESPACE, buildEnvSecret(input.deploymentId, envVars));
    } catch (err) {
      console.error('[deploy-orchestrator] createSecret failed', err);
      throw err;
    }
  }

  const deployment = createAppDeploymentManifest(manifestsInput);
  const service = createAppServiceManifest(manifestsInput);
  const ingress = createAppIngressManifest(manifestsInput);

  try {
    await createDeployment(APPS_NAMESPACE, deployment);
  } catch (err) {
    console.error('[deploy-orchestrator] createDeployment failed', err);
    throw err;
  }
  try {
    await createService(APPS_NAMESPACE, service);
  } catch (err) {
    console.error('[deploy-orchestrator] createService failed', err);
    throw err;
  }
  try {
    await createIngress(APPS_NAMESPACE, ingress);
  } catch (err) {
    console.error('[deploy-orchestrator] createIngress failed', err);
    throw err;
  }

  return {
    namespace: APPS_NAMESPACE,
    k8sDeployment: deployment.metadata!.name!,
    host,
    url: `http://${host}:8080/`,
  };
}

export async function teardownDeploy(deploymentId: string): Promise<void> {
  const name = `app-${deploymentId}`;
  await Promise.all([
    deleteIngress(APPS_NAMESPACE, name),
    deleteService(APPS_NAMESPACE, name),
    deleteDeployment(APPS_NAMESPACE, name),
    deleteSecret(APPS_NAMESPACE, `env-app-${deploymentId}`),
  ]);
}
