import { randomUUID } from 'node:crypto';
import { Database } from '@elitjs/database';
import type { EnvVar, EnvVarScope } from '@web-deploy/shared-types';

const db = new Database({ dir: './data/env-vars', language: 'ts' });

/** Normalize missing scope to 'runtime' so callers can rely on the field. */
export function scopeOf(v: EnvVar): EnvVarScope {
  return v.scope === 'build' ? 'build' : 'runtime';
}

export async function listEnvVarsByProject(projectId: string): Promise<EnvVar[]> {
  try {
    const code = db.read('env-vars');
    const match = code?.match(/export const envVars = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    const all = JSON.parse(match[1]) as EnvVar[];
    return all.filter((v) => v.projectId === projectId);
  } catch {
    return [];
  }
}

export async function deleteEnvVarsByProject(projectId: string): Promise<void> {
  const all = await readAll();
  await writeAll(all.filter((v) => v.projectId !== projectId));
}

export async function replaceAllEnvVars(
  projectId: string,
  items: { key: string; encryptedValue: string; scope?: EnvVarScope }[]
): Promise<EnvVar[]> {
  const all = await readAll();
  const kept = all.filter((v) => v.projectId !== projectId);
  const now = new Date().toISOString();
  const created: EnvVar[] = items.map((item) => ({
    id: randomUUID(),
    projectId,
    key: item.key,
    encryptedValue: item.encryptedValue,
    scope: item.scope === 'build' ? 'build' : 'runtime',
    createdAt: now,
  }));
  await writeAll([...kept, ...created]);
  return created;
}

async function readAll(): Promise<EnvVar[]> {
  try {
    const code = db.read('env-vars');
    const match = code?.match(/export const envVars = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as EnvVar[];
  } catch {
    return [];
  }
}

async function writeAll(vars: EnvVar[]): Promise<void> {
  const code = `export const envVars = ${JSON.stringify(vars, null, 2)};\n`;
  db.save('env-vars', code);
}
