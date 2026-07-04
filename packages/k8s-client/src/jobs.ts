import {
  KubeConfig,
  BatchV1Api,
  type V1Job,
  type V1JobStatus,
} from '@kubernetes/client-node';

let kubeConfig: KubeConfig | null = null;
let batchApi: BatchV1Api | null = null;

function getBatchApi(): BatchV1Api {
  if (batchApi) return batchApi;
  kubeConfig = new KubeConfig();
  kubeConfig.loadFromDefault();
  batchApi = kubeConfig.makeApiClient(BatchV1Api);
  return batchApi;
}

export async function createJob(namespace: string, job: V1Job): Promise<V1Job> {
  const batch = getBatchApi();
  return batch.createNamespacedJob({ namespace, body: job });
}

function isNotFound(err: unknown): boolean {
  const code = (err as { code?: number; statusCode?: number }).code
    ?? (err as { statusCode?: number }).statusCode;
  return code === 404;
}

export async function getJob(namespace: string, name: string): Promise<V1Job | null> {
  const batch = getBatchApi();
  try {
    return await batch.readNamespacedJob({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

export async function deleteJob(namespace: string, name: string): Promise<void> {
  const batch = getBatchApi();
  try {
    await batch.deleteNamespacedJob({ name, namespace });
  } catch (err) {
    if (isNotFound(err)) return;
    throw err;
  }
}

export type JobPhase = 'pending' | 'running' | 'complete' | 'failed';

export interface JobStatusSnapshot {
  phase: JobPhase;
  succeeded: number;
  failed: number;
  active: number;
  message?: string;
  startTime?: Date;
  completionTime?: Date;
}

function phaseFromStatus(status: V1JobStatus | undefined): JobPhase {
  if (!status) return 'pending';
  const conditions = status.conditions ?? [];
  const failed = conditions.find((c) => c.type === 'Failed' && c.status === 'True');
  const complete = conditions.find((c) => c.type === 'Complete' && c.status === 'True');
  if (complete) return 'complete';
  if (failed) return 'failed';
  if ((status.active ?? 0) > 0) return 'running';
  return 'pending';
}

export async function getJobStatus(
  namespace: string,
  name: string
): Promise<JobStatusSnapshot | null> {
  const job = await getJob(namespace, name);
  if (!job || !job.status) return null;
  const status = job.status;
  const conditions = status.conditions ?? [];
  const failedCondition = conditions.find(
    (c) => c.type === 'Failed' && c.status === 'True'
  );
  return {
    phase: phaseFromStatus(status),
    succeeded: status.succeeded ?? 0,
    failed: status.failed ?? 0,
    active: status.active ?? 0,
    message: failedCondition?.message,
    startTime: status.startTime,
    completionTime: status.completionTime,
  };
}
