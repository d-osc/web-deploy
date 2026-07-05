import {
  createDeployment,
  createService,
  getService,
  replaceService,
  createIngress,
  getIngress,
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
  createProjectStableServiceManifest,
  createProjectStableIngressManifest,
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

// ─── Project-stable routing ────────────────────────────────────────────────
//
// See manifests.ts for the design. Public surface: `projectStableUrl` lets
// callers compute the stable URL from the projectId without touching k8s
// (used to surface on the dashboard even before the first deploy succeeds),
// and `applyProjectStableRouting` is the side-effectful "point the stable
// Service at deployment X" call, invoked once per successful main-branch deploy.

export function projectStableUrl(projectId: string): string {
  return `http://${projectId}.${APPS_BASE_DOMAIN}:8080/`;
}

/**
 * Idempotent: ensure the project's stable Service + Ingress exist, then point
 * the stable Service at the freshly-ready deployment by patching its selector.
 * Safe to call on every deploy — the Ingress is only created once (its host is
 * fixed per-project), and the Service selector is a cheap PUT.
 *
 * We look up the deployment's container port via the framework map (same logic
 * as startDeploy) so the stable Service's targetPort matches what the
 * deployment's pod actually listens on.
 */
export async function applyProjectStableRouting(
  projectId: string,
  deploymentId: string,
  framework: string
): Promise<{ url: string }> {
  const containerPort = frameworkPort(framework);
  const host = `${projectId}.${APPS_BASE_DOMAIN}`;
  const stableServiceName = `app-${projectId}-stable`;
  const stableIngressName = `app-${projectId}-stable`;

  // Selector that points traffic at the freshly-ready deployment. Matches the
  // labels stamped on the deployment's pod template (LABELS in manifests.ts).
  const targetSelector = {
    'app.kubernetes.io/managed-by': 'web-deploy',
    'web-deploy/project-id': projectId,
    'web-deploy/deployment-id': deploymentId,
  };

  // Read-modify-write so we don't blow away labels/metadata that k8s or other
  // controllers may have added. If the Service doesn't exist yet (first deploy
  // for this project), create it with the patched selector already applied.
  const existingService = await getService(APPS_NAMESPACE, stableServiceName);
  if (existingService) {
    const patched: typeof existingService = {
      ...existingService,
      spec: {
        ...(existingService.spec ?? {}),
        // Override the port too in case the framework changed since last deploy
        // (e.g., static → next switches port 80 → 4000). Cheap and correct.
        selector: targetSelector,
        ports: [{ port: 80, targetPort: containerPort, protocol: 'TCP' }],
      },
    };
    try {
      await replaceService(APPS_NAMESPACE, stableServiceName, patched);
    } catch (err) {
      console.error(
        `[deploy-orchestrator] replaceService(stable) failed for project ${projectId}:`,
        err
      );
      throw err;
    }
  } else {
    const fresh = createProjectStableServiceManifest({
      projectId,
      namespace: APPS_NAMESPACE,
      containerPort,
    });
    // Stamp the target selector on the just-created empty selector so the
    // first deploy is immediately routable.
    fresh.spec!.selector = targetSelector;
    try {
      await createService(APPS_NAMESPACE, fresh);
    } catch (err) {
      console.error(
        `[deploy-orchestrator] createService(stable) failed for project ${projectId}:`,
        err
      );
      throw err;
    }
  }

  // Ingress host never changes per-project, so only create if missing.
  const existingIngress = await getIngress(APPS_NAMESPACE, stableIngressName);
  if (!existingIngress) {
    const ingressManifest = createProjectStableIngressManifest({
      projectId,
      namespace: APPS_NAMESPACE,
      host,
    });
    try {
      await createIngress(APPS_NAMESPACE, ingressManifest);
    } catch (err) {
      console.error(
        `[deploy-orchestrator] createIngress(stable) failed for project ${projectId}:`,
        err
      );
      throw err;
    }
  }

  return { url: `http://${host}:8080/` };
}

/**
 * Tear down the project-stable Service + Ingress. Called when a project is
 * deleted entirely. Safe to call even if the resources were never created.
 */
export async function teardownProjectStableRouting(projectId: string): Promise<void> {
  const name = `app-${projectId}-stable`;
  await Promise.all([
    deleteIngress(APPS_NAMESPACE, name),
    deleteService(APPS_NAMESPACE, name),
  ]);
}
