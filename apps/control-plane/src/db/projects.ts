import { Database } from 'elit/database';
import type { Project } from '@web-deploy/shared-types';

const db = new Database({ dir: './data/projects', language: 'ts' });

export async function listProjects(): Promise<Project[]> {
  try {
    const code = db.read('projects');
    const match = code?.match(/export const projects = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as Project[];
  } catch {
    return [];
  }
}

export async function getProject(id: string): Promise<Project | null> {
  const all = await listProjects();
  return all.find((p) => p.id === id) ?? null;
}

export async function saveProjects(projects: Project[]): Promise<void> {
  const code = `export const projects = ${JSON.stringify(projects, null, 2)};\n`;
  db.save('projects', code);
}
