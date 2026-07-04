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

export async function retryCommand(argv: string[]): Promise<void> {
  const projectId = argv[0];
  const sourceDepId = argv[1];
  if (!projectId || !sourceDepId) {
    throw new Error('Usage: web-deploy retry <project-id> <source-deployment-id>');
  }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a?.startsWith('--')) continue;
    throw new Error(`Unexpected argument: ${a}`);
  }
  const r = await apiFetch<CreateDeploymentResponse>(
    `/api/projects/${projectId}/deployments/${sourceDepId}/retry`,
    { method: 'POST' }
  );
  const deployment = r.deployment;
  if (isJsonMode()) {
    printJson(deployment);
    return;
  }
  console.log(
    `Created retry deployment ${deployment.id} from ${sourceDepId} (status: ${deployment.status})`
  );

  let lastStatus: string = deployment.status;
  while (true) {
    await sleep(POLL_INTERVAL_MS);
    const d = await apiFetch<Deployment>(`/api/deployments/${deployment.id}`);
    if (d.status !== lastStatus) {
      console.log(`${lastStatus} -> ${d.status}`);
      lastStatus = d.status;
    }
    if (d.status === 'ready') {
      console.log(`Ready: ${d.url ?? '(no url)'}`);
      return;
    }
    if (d.status === 'failed') {
      throw new Error(
        `Retry failed${d.errorMessage ? `: ${d.errorMessage}` : ''}`
      );
    }
  }
}
