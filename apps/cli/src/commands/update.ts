import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { Project, ProjectUpdateRequest } from '@web-deploy/shared-types';

const FRAMEWORKS = ['static', 'next', 'vite', 'elit'] as const;
type Framework = (typeof FRAMEWORKS)[number];

export async function updateCommand(argv: string[]): Promise<void> {
  const projectId = argv[0];
  if (!projectId) {
    throw new Error(
      'Usage: web-deploy update <project-id> [--name <n>] [--branch <b>] [--framework <fw>] [--repo <owner/repo>]'
    );
  }
  const patch: ProjectUpdateRequest = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--name') {
      const v = argv[++i];
      if (!v) throw new Error('--name requires a value');
      patch.name = v;
    } else if (a?.startsWith('--name=')) {
      patch.name = a.slice('--name='.length);
    } else if (a === '--branch') {
      const v = argv[++i];
      if (!v) throw new Error('--branch requires a value');
      patch.branch = v;
    } else if (a?.startsWith('--branch=')) {
      patch.branch = a.slice('--branch='.length);
    } else if (a === '--framework') {
      const v = argv[++i];
      if (!v) throw new Error('--framework requires a value');
      if (!FRAMEWORKS.includes(v as Framework)) {
        throw new Error(`Invalid framework "${v}". Supported: ${FRAMEWORKS.join(', ')}`);
      }
      patch.framework = v as Framework;
    } else if (a?.startsWith('--framework=')) {
      const v = a.slice('--framework='.length);
      if (!FRAMEWORKS.includes(v as Framework)) {
        throw new Error(`Invalid framework "${v}". Supported: ${FRAMEWORKS.join(', ')}`);
      }
      patch.framework = v as Framework;
    } else if (a === '--repo') {
      const v = argv[++i];
      if (!v) throw new Error('--repo requires a value');
      patch.repo = v;
    } else if (a?.startsWith('--repo=')) {
      patch.repo = a.slice('--repo='.length);
    } else if (a) {
      throw new Error(`Unexpected argument: ${a}`);
    }
  }
  if (Object.keys(patch).length === 0) {
    throw new Error(
      'Nothing to update. Pass at least one of --name, --branch, --framework, --repo.'
    );
  }
  const updated = await apiFetch<Project>(`/api/projects/${projectId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  if (isJsonMode()) {
    printJson(updated);
    return;
  }
  console.log(`Updated ${projectId}:`);
  if (patch.name) console.log(`  Name: ${updated.name}`);
  if (patch.framework) console.log(`  Framework: ${updated.framework}`);
  if (patch.branch) console.log(`  Branch: ${updated.gitSource.branch}`);
  if (patch.repo) console.log(`  Repo: ${updated.gitSource.repo}`);
}
