import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type {
  CreateDeploymentResponse,
  Deployment,
} from '@web-deploy/shared-types';

const POLL_INTERVAL_MS = 4000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function deployCommand(argv: string[]): Promise<void> {
  const projectId = argv[0];
  if (!projectId) {
    throw new Error('Usage: web-deploy deploy <project-id>');
  }
  const r = await apiFetch<CreateDeploymentResponse>(
    `/api/projects/${projectId}/deployments`,
    { method: 'POST' }
  );
  const deployment = r.deployment;
  if (!isJsonMode()) {
    console.log(`Created deployment ${deployment.id} (status: ${deployment.status})`);
  }

  let lastStatus: string = deployment.status;
  while (true) {
    await sleep(POLL_INTERVAL_MS);
    const d = await apiFetch<Deployment>(`/api/deployments/${deployment.id}`);
    if (d.status !== lastStatus) {
      if (!isJsonMode()) console.log(`${lastStatus} -> ${d.status}`);
      lastStatus = d.status;
    }
    if (d.status === 'ready') {
      if (isJsonMode()) {
        printJson({ id: d.id, status: d.status, url: d.url, imageTag: d.imageTag });
      } else {
        console.log(`Ready: ${d.url ?? '(no url)'}`);
      }
      return;
    }
    if (d.status === 'failed') {
      throw new Error(
        `Deployment failed${d.errorMessage ? `: ${d.errorMessage}` : ''}`
      );
    }
  }
}
