import { Database } from '@elitjs/database';
import type { GitProvider } from '@web-deploy/shared-types';

interface StoredVcsToken {
  projectId: string;
  provider: GitProvider;
  encryptedToken: string;
  updatedAt: string;
}

const db = new Database({ dir: './data/vcs-tokens', language: 'ts' });

export async function getVcsToken(projectId: string): Promise<StoredVcsToken | null> {
  const all = await readAll();
  return all.find((t) => t.projectId === projectId) ?? null;
}

export async function saveVcsToken(
  projectId: string,
  provider: GitProvider,
  encryptedToken: string
): Promise<StoredVcsToken> {
  const all = await readAll();
  const without = all.filter((t) => t.projectId !== projectId);
  const stored: StoredVcsToken = {
    projectId,
    provider,
    encryptedToken,
    updatedAt: new Date().toISOString(),
  };
  await writeAll([...without, stored]);
  return stored;
}

export async function deleteVcsToken(projectId: string): Promise<void> {
  const all = await readAll();
  const without = all.filter((t) => t.projectId !== projectId);
  await writeAll(without);
}

async function readAll(): Promise<StoredVcsToken[]> {
  try {
    const code = db.read('vcs-tokens');
    const match = code?.match(/export const vcsTokens = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as StoredVcsToken[];
  } catch {
    return [];
  }
}

async function writeAll(tokens: StoredVcsToken[]): Promise<void> {
  const code = `export const vcsTokens = ${JSON.stringify(tokens, null, 2)};\n`;
  db.save('vcs-tokens', code);
}
