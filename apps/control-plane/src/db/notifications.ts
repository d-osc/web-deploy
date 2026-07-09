import { Database } from '@elitjs/database';

interface StoredNotificationConfig {
  projectId: string;
  encryptedSlackUrl: string | null;
  encryptedDiscordUrl: string | null;
  updatedAt: string;
}

const db = new Database({ dir: './data/notifications', language: 'ts' });

export async function getNotificationConfig(
  projectId: string
): Promise<StoredNotificationConfig | null> {
  const all = await readAll();
  return all.find((c) => c.projectId === projectId) ?? null;
}

export async function saveNotificationConfig(
  projectId: string,
  encryptedSlackUrl: string | null,
  encryptedDiscordUrl: string | null
): Promise<StoredNotificationConfig> {
  const all = await readAll();
  const without = all.filter((c) => c.projectId !== projectId);
  const stored: StoredNotificationConfig = {
    projectId,
    encryptedSlackUrl,
    encryptedDiscordUrl,
    updatedAt: new Date().toISOString(),
  };
  await writeAll([...without, stored]);
  return stored;
}

export async function deleteNotificationConfig(projectId: string): Promise<void> {
  const all = await readAll();
  const without = all.filter((c) => c.projectId !== projectId);
  await writeAll(without);
}

async function readAll(): Promise<StoredNotificationConfig[]> {
  try {
    const code = db.read('notifications');
    const match = code?.match(/export const notifications = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as StoredNotificationConfig[];
  } catch {
    return [];
  }
}

async function writeAll(configs: StoredNotificationConfig[]): Promise<void> {
  const code = `export const notifications = ${JSON.stringify(configs, null, 2)};\n`;
  db.save('notifications', code);
}
