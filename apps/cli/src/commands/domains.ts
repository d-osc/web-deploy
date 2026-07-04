import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type {
  Domain,
  DomainListResponse,
} from '@web-deploy/shared-types';

async function domainsList(projectId: string): Promise<void> {
  const r = await apiFetch<DomainListResponse>(
    `/api/projects/${projectId}/domains`
  );
  if (isJsonMode()) {
    printJson(r.domains);
    return;
  }
  if (r.domains.length === 0) {
    console.log('(no custom domains)');
    return;
  }
  console.log('ID\tHOSTNAME\tSTATUS\tSSL\tTOKEN');
  for (const d of r.domains) {
    console.log(
      `${d.id}\t${d.hostname}\t${d.status}\t${d.sslStatus}\t${d.verificationToken}`
    );
  }
}

async function domainsAdd(projectId: string, hostname: string): Promise<void> {
  const d = await apiFetch<Domain>(
    `/api/projects/${projectId}/domains`,
    { method: 'POST', body: JSON.stringify({ hostname }) }
  );
  console.log(`Added ${d.hostname}`);
  console.log(`To verify, add TXT record:`);
  console.log(`  _web-deploy.${d.hostname} = ${d.verificationToken}`);
  console.log(`Then run: web-deploy domains verify ${projectId} ${hostname}`);
}

async function domainsRemove(
  projectId: string,
  hostnameOrId: string
): Promise<void> {
  const list = await apiFetch<DomainListResponse>(
    `/api/projects/${projectId}/domains`
  );
  const match = list.domains.find(
    (d) => d.id === hostnameOrId || d.hostname === hostnameOrId
  );
  if (!match) {
    throw new Error(`No domain matching "${hostnameOrId}" on this project`);
  }
  await apiFetch<{ ok: true }>(
    `/api/projects/${projectId}/domains/${match.id}`,
    { method: 'DELETE' }
  );
  console.log(`Removed ${match.hostname}`);
}

async function domainsVerify(
  projectId: string,
  hostnameOrId: string
): Promise<void> {
  const list = await apiFetch<DomainListResponse>(
    `/api/projects/${projectId}/domains`
  );
  const match = list.domains.find(
    (d) => d.id === hostnameOrId || d.hostname === hostnameOrId
  );
  if (!match) {
    throw new Error(`No domain matching "${hostnameOrId}" on this project`);
  }
  const d = await apiFetch<Domain>(
    `/api/projects/${projectId}/domains/${match.id}/verify`,
    { method: 'POST' }
  );
  if (d.status === 'verified') {
    console.log(
      `Verified ${d.hostname}. TLS issuance in progress (check \`web-deploy domains list ${projectId}\` for ssl status).`
    );
  } else {
    console.log(
      `Verification failed for ${d.hostname}: ${d.errorMessage ?? 'unknown error'}`
    );
    process.exitCode = 1;
  }
}

export async function domainsCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  const projectId = argv[1];
  const arg = argv[2];
  if (!sub || !projectId) {
    throw new Error(
      'Usage: web-deploy domains <list|add|remove|verify> <project-id> [hostname]'
    );
  }
  if (sub === 'list') return domainsList(projectId);
  if (sub === 'add') {
    if (!arg) throw new Error('Usage: web-deploy domains add <project-id> <hostname>');
    return domainsAdd(projectId, arg);
  }
  if (sub === 'remove') {
    if (!arg) throw new Error('Usage: web-deploy domains remove <project-id> <hostname-or-id>');
    return domainsRemove(projectId, arg);
  }
  if (sub === 'verify') {
    if (!arg) throw new Error('Usage: web-deploy domains verify <project-id> <hostname-or-id>');
    return domainsVerify(projectId, arg);
  }
  throw new Error(
    'Usage: web-deploy domains <list|add|remove|verify> <project-id> [hostname]'
  );
}
