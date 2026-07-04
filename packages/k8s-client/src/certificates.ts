import {
  KubeConfig,
  CustomObjectsApi,
  NetworkingV1Api,
  type V1Ingress,
} from '@kubernetes/client-node';

let kubeConfig: KubeConfig | null = null;
let customApi: CustomObjectsApi | null = null;
let networkingApi: NetworkingV1Api | null = null;

const GROUP = 'cert-manager.io';
const VERSION = 'v1';
const PLURAL = 'certificates';

interface CertificateStatus {
  conditions?: Array<{
    type: string;
    status: 'True' | 'False' | 'Unknown';
    message?: string;
    reason?: string;
  }>;
}

interface CertificateResource {
  apiVersion: string;
  kind: string;
  metadata: {
    name: string;
    namespace: string;
    annotations?: Record<string, string>;
    labels?: Record<string, string>;
  };
  spec: {
    secretName: string;
    dnsNames: string[];
    issuerRef: { name: string; kind: string };
  };
  status?: CertificateStatus;
}

function load(): KubeConfig {
  if (kubeConfig) return kubeConfig;
  kubeConfig = new KubeConfig();
  kubeConfig.loadFromDefault();
  customApi = kubeConfig.makeApiClient(CustomObjectsApi);
  networkingApi = kubeConfig.makeApiClient(NetworkingV1Api);
  return kubeConfig;
}

function custom(): CustomObjectsApi {
  load();
  return customApi!;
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

export interface CreateCertificateInput {
  namespace: string;
  name: string;
  hostname: string;
  secretName: string;
  issuerName?: string;
  issuerKind?: 'ClusterIssuer' | 'Issuer';
  annotations?: Record<string, string>;
}

export async function createCertificate(
  input: CreateCertificateInput
): Promise<CertificateResource> {
  const resource: CertificateResource = {
    apiVersion: `${GROUP}/${VERSION}`,
    kind: 'Certificate',
    metadata: {
      name: input.name,
      namespace: input.namespace,
      annotations: input.annotations,
      labels: { 'app.kubernetes.io/managed-by': 'web-deploy' },
    },
    spec: {
      secretName: input.secretName,
      dnsNames: [input.hostname],
      issuerRef: {
        name: input.issuerName ?? 'web-deploy-ca',
        kind: input.issuerKind ?? 'ClusterIssuer',
      },
    },
  };
  const res = await custom().createNamespacedCustomObject({
    group: GROUP,
    version: VERSION,
    namespace: input.namespace,
    plural: PLURAL,
    body: resource as unknown as Record<string, unknown>,
  });
  return res as unknown as CertificateResource;
}

export async function getCertificate(
  namespace: string,
  name: string
): Promise<CertificateResource | null> {
  try {
    const res = await custom().getNamespacedCustomObject({
      group: GROUP,
      version: VERSION,
      namespace,
      name,
      plural: PLURAL,
    });
    return res as unknown as CertificateResource;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

export interface CertificateStatusSnapshot {
  ready: boolean;
  failed: boolean;
  message?: string;
}

export async function getCertificateStatus(
  namespace: string,
  name: string
): Promise<CertificateStatusSnapshot | null> {
  const cert = await getCertificate(namespace, name);
  if (!cert) return null;
  const conds = cert.status?.conditions ?? [];
  const ready = conds.find((c) => c.type === 'Ready' && c.status === 'True');
  const failed = conds.find((c) => c.type === 'Ready' && c.status === 'False' && c.reason === 'Failed');
  const issuing = conds.find((c) => c.type === 'Issuing');
  const message = failed?.message ?? issuing?.message;
  return {
    ready: Boolean(ready),
    failed: Boolean(failed),
    message,
  };
}

export async function deleteCertificate(
  namespace: string,
  name: string
): Promise<void> {
  try {
    await custom().deleteNamespacedCustomObject({
      group: GROUP,
      version: VERSION,
      namespace,
      name,
      plural: PLURAL,
    });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
}

export interface IngressTlsHost {
  hostname: string;
  serviceName: string;
  tlsSecretName?: string;
}

/**
 * Replace the rules and TLS entries on an existing Ingress via PUT.
 * Reads the current Ingress, swaps in the new rules/tls, and PUTs it back.
 */
export async function patchIngressHosts(
  namespace: string,
  ingressName: string,
  hosts: IngressTlsHost[]
): Promise<V1Ingress> {
  const rules = hosts.map((h) => ({
    host: h.hostname,
    http: {
      paths: [
        {
          path: '/',
          pathType: 'Prefix' as const,
          backend: {
            service: { name: h.serviceName, port: { number: 80 } },
          },
        },
      ],
    },
  }));
  const tls = hosts
    .filter((h) => h.tlsSecretName)
    .map((h) => ({ hosts: [h.hostname], secretName: h.tlsSecretName! }));

  const current = await networking().readNamespacedIngress({
    name: ingressName,
    namespace,
  });
  const updated: V1Ingress = {
    ...current,
    apiVersion: 'networking.k8s.io/v1',
    kind: 'Ingress',
    spec: {
      ...(current.spec ?? {}),
      ingressClassName: current.spec?.ingressClassName ?? 'nginx',
      rules,
      tls: tls.length > 0 ? tls : undefined,
    },
  };
  const res = await networking().replaceNamespacedIngress({
    name: ingressName,
    namespace,
    body: updated,
  });
  return res;
}
