import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { ProjectListResponse } from '@web-deploy/shared-types';

export async function projectsCommand(argv: string[]): Promise<void> {
  // Support optional subcommand: `projects` (list) or `projects delete <id>`.
  const sub = argv[0];
  if (sub === 'delete') {
    const id = argv[1];
    if (!id) {
      throw new Error('Usage: web-deploy projects delete <project-id>');
    }
    await apiFetch(`/api/projects/${id}`, { method: 'DELETE' });
    if (isJsonMode()) {
      printJson({ deleted: id });
      return;
    }
    console.log(
      `Deleted ${id}. Tore down deployments, ingresses, custom-domain certs, env-vars, and tokens.`
    );
    return;
  }

  if (sub && sub !== 'list') {
    throw new Error(`Unknown subcommand: ${sub} (expected: delete, or none to list)`);
  }

  const r = await apiFetch<ProjectListResponse>('/api/projects');
  if (isJsonMode()) {
    printJson(r.projects);
    return;
  }
  const rows = r.projects;
  if (rows.length === 0) {
    console.log('(no projects)');
    return;
  }
  console.log('ID\tNAME\tFRAMEWORK\tCREATED');
  for (const p of rows) {
    const created = new Date(p.createdAt).toISOString().slice(0, 19);
    console.log(`${p.id}\t${p.name}\t${p.framework}\t${created}`);
  }
}
