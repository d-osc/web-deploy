import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

export interface CliConfig {
  server: string;
  token: string;
}

export function configPath(): string {
  return join(homedir(), '.web-deploy', 'config.json');
}

export async function loadConfig(): Promise<CliConfig | null> {
  try {
    const raw = await readFile(configPath(), 'utf8');
    const parsed = JSON.parse(raw) as CliConfig;
    if (typeof parsed.server !== 'string' || typeof parsed.token !== 'string') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveConfig(cfg: CliConfig): Promise<void> {
  const dir = join(homedir(), '.web-deploy');
  await mkdir(dir, { recursive: true });
  await writeFile(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

export async function requireConfig(): Promise<CliConfig> {
  const cfg = await loadConfig();
  if (!cfg) {
    throw new Error(
      `Not logged in. Run \`web-deploy login <server-url>\` first. (Looking for ${configPath()})`
    );
  }
  return cfg;
}
