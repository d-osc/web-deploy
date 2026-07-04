import {
  createCertificate,
  getCertificateStatus,
  deleteCertificate,
  patchIngressHosts,
} from '@web-deploy/k8s-client';
import {
  listDeployments,
  patchDeployment,
} from './db/deployments.ts';
import {
  listVerifiedDomainsByProject,
  updateDomain,
  type DomainStatus,
  type SslStatus,
} from './db/domains.ts';

const APPS_NAMESPACE = process.env.APPS_NAMESPACE ?? 'web-deploy-apps';
const APPS_BASE_DOMAIN = process.env.APPS_BASE_DOMAIN ?? '127.0.0.1.sslip.io';
/**
 * Which cert-manager ClusterIssuer to use when issuing TLS certs for verified
 * custom domains. Defaults to the self-signed CA issuer (works on local k3d
 * with no external dependencies). Switch to `web-deploy-le-staging` or
 * `web-deploy-le-prod` on a publicly reachable cluster for real Let's Encrypt
 * certs. The chosen issuer must exist before verify is called — see
 * infra/k8s/cert-manager-issuers.yaml.
 */
const CERT_ISSUER = process.env.CERT_ISSUER ?? 'web-deploy-ca';
const POLL_INTERVAL_MS = 4000;
const MAX_POLL_DURATION_MS = 5 * 60 * 1000;

const activeCertPollers = new Map<string, NodeJS.Timeout>();

export interface ApplyDomainResult {
  certificateCreated: boolean;
}

/**
 * Issue (or re-use) a Certificate for the hostname, then patch the project's
 * current ready deployment's Ingress to serve the hostname over TLS.
 * Returns once the Certificate exists; cert readiness is tracked via a poller.
 */
export async function applyVerifiedDomain(
  domainId: string,
  projectId: string,
  hostname: string
): Promise<ApplyDomainResult> {
  const certName = certNameFor(hostname);
  try {
    await createCertificate({
      namespace: APPS_NAMESPACE,
      name: certName,
      hostname,
      secretName: tlsSecretNameFor(hostname),
      issuerName: CERT_ISSUER,
      annotations: {
        'web-deploy/domain-id': domainId,
        'web-deploy/project-id': projectId,
      },
    });
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code !== 409) {
      await updateDomain(domainId, {
        sslStatus: 'failed',
        errorMessage: `Failed to create certificate: ${(err as Error).message}`,
      });
      throw err;
    }
  }

  startCertReadyPolling(domainId, certName, hostname, projectId);
  return { certificateCreated: true };
}

function startCertReadyPolling(
  domainId: string,
  certName: string,
  hostname: string,
  projectId: string
): void {
  if (activeCertPollers.has(domainId)) return;
  const startedAt = Date.now();
  const interval = setInterval(async () => {
    try {
      const elapsed = Date.now() - startedAt;
      if (elapsed > MAX_POLL_DURATION_MS) {
        await updateDomain(domainId, {
          sslStatus: 'failed',
          errorMessage: 'Certificate issuance timed out',
        });
        clearPoller(domainId);
        return;
      }
      const snap = await getCertificateStatus(APPS_NAMESPACE, certName);
      if (!snap) {
        await updateDomain(domainId, {
          sslStatus: 'failed',
          errorMessage: 'Certificate disappeared during issuance',
        });
        clearPoller(domainId);
        return;
      }
      if (snap.ready) {
        await patchIngressForProject(projectId, hostname);
        await updateDomain(domainId, {
          sslStatus: 'ready',
          errorMessage: undefined,
        });
        clearPoller(domainId);
      } else if (snap.failed) {
        await updateDomain(domainId, {
          sslStatus: 'failed',
          errorMessage: snap.message ?? 'Certificate issuance failed',
        });
        clearPoller(domainId);
      }
    } catch (err) {
      console.error(`[domain-pipeline] cert poll error for ${domainId}:`, err);
    }
  }, POLL_INTERVAL_MS);
  activeCertPollers.set(domainId, interval);
}

function clearPoller(domainId: string): void {
  const interval = activeCertPollers.get(domainId);
  if (interval) {
    clearInterval(interval);
    activeCertPollers.delete(domainId);
  }
}

async function patchIngressForProject(
  projectId: string,
  _justVerifiedHost: string
): Promise<void> {
  const all = await listDeployments();
  const current = all
    .filter((d) => d.projectId === projectId && d.status === 'ready' && d.k8sDeployment)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!current || !current.k8sDeployment) return;
  await repatchIngressFor(current.id, projectId);
}

export async function repatchIngressFor(
  deploymentId: string,
  projectId: string
): Promise<void> {
  const verified = await listVerifiedDomainsByProject(projectId);
  const serviceName = `app-${deploymentId}`;
  const wildcardHost = `${deploymentId}.${APPS_BASE_DOMAIN}`;
  const hosts = [
    { hostname: wildcardHost, serviceName },
    ...verified.map((d) => ({
      hostname: d.hostname,
      serviceName,
      tlsSecretName: tlsSecretNameFor(d.hostname),
    })),
  ];
  try {
    await patchIngressHosts(APPS_NAMESPACE, `app-${deploymentId}`, hosts);
  } catch (err) {
    console.error(
      `[domain-pipeline] failed to patch ingress for ${deploymentId}:`,
      err
    );
  }
}

export async function removeDomainFromIngress(
  projectId: string,
  hostname: string
): Promise<void> {
  const certName = certNameFor(hostname);
  await deleteCertificate(APPS_NAMESPACE, certName).catch((err) => {
    console.error(`[domain-pipeline] deleteCertificate ${certName}:`, err);
  });
  const all = await listDeployments();
  const current = all
    .filter((d) => d.projectId === projectId && d.status === 'ready' && d.k8sDeployment)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!current || !current.k8sDeployment) return;
  await repatchIngressFor(current.id, projectId);
}

export function certNameFor(hostname: string): string {
  return `tls-${hostname.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}`.slice(0, 63);
}

export function tlsSecretNameFor(hostname: string): string {
  return `tls-${hostname.replace(/[^a-z0-9-]/gi, '-').toLowerCase()}`.slice(0, 63);
}

export type { DomainStatus, SslStatus };
export { patchDeployment };
export const activeCertIssuer = CERT_ISSUER;
