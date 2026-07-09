import { createState } from '@elitjs/state';
import type { Project } from '@web-deploy/shared-types';

/**
 * Module-level project cache. The ProjectShell reads from here synchronously
 * so the sidebar header paints the project name on first render instead of
 * flashing "Loading…". Misses fall through to a real fetch.
 *
 * This is deliberately NOT a generic store — it only holds project records
 * for the currently-mounted project tabs. Mutation pages (Settings rename,
 * Overview delete) call `setCachedProject` / `clearCachedProject` so the
 * sidebar stays in sync without each tab needing its own refetch.
 */
export const cacheState = createState<Record<string, Project>>({});

export function readCachedProject(id: string): Project | undefined {
  return cacheState.value[id];
}

export function setCachedProject(project: Project): void {
  cacheState.value = { ...cacheState.value, [project.id]: project };
}

export function clearCachedProject(id: string): void {
  const next = { ...cacheState.value };
  delete next[id];
  cacheState.value = next;
}
