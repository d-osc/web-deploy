import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { Deployment } from '@web-deploy/shared-types';

export async function cancelCommand(argv: string[]): Promise<void> {
  const deploymentId = argv[0];
  if (!deploymentId) {
    throw new Error('Usage: web-deploy cancel <deployment-id>');
  }
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a) throw new Error(`Unexpected argument: ${a}`);
  }
  const updated = await apiFetch<Deployment>(
    `/api/deployments/${deploymentId}/cancel`,
    { method: 'POST' }
  );
  if (isJsonMode()) {
    printJson(updated);
    return;
  }
  console.log(
    `Cancelled ${deploymentId} (status: ${updated.status}` +
      (updated.errorMessage ? ` · ${updated.errorMessage}` : '') +
      ')'
  );
}
