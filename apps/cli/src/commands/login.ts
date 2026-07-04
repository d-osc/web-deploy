import { saveConfig } from '../config.js';
import type { CurrentUserResponse } from '@web-deploy/shared-types';

/**
 * Passwordless login. The user generates a PAT from the dashboard's Settings
 * page (Settings → Personal Access Tokens → Generate) and pastes it here. We
 * validate against /api/me so a bad token fails fast rather than on the next
 * command. The OAuth login flow itself is dashboard-only because it requires
 * a browser redirect — the CLI can't complete the OAuth dance.
 *
 * Usage:
 *   web-deploy login <server> --token <pat>
 *   web-deploy login <server>            # prompts for token interactively
 */

function promptToken(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    process.stdin.setEncoding('utf8');
    const onData = (chunk: Buffer | string): void => {
      process.stdin.removeListener('data', onData);
      process.stdin.pause();
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      process.stdout.write('\n');
      resolve(text.replace(/\r?\n$/, ''));
    };
    process.stdin.resume();
    process.stdin.once('data', onData);
  });
}

export async function loginCommand(argv: string[]): Promise<void> {
  const server = argv[0];
  if (!server) {
    throw new Error('Usage: web-deploy login <server-url> --token <pat>');
  }

  // Parse --token <value> from the remaining args. Allow --token=value too.
  let token: string | undefined;
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--token' && i + 1 < argv.length) {
      token = argv[++i];
    } else if (a?.startsWith('--token=')) {
      token = a.slice('--token='.length);
    } else {
      throw new Error(`Unknown argument: ${a}. Usage: web-deploy login <server> --token <pat>`);
    }
  }

  if (!token) {
    token = await promptToken('Personal Access Token (wdp_…): ');
  }
  if (!token) {
    throw new Error('Token is required');
  }

  const serverUrl = server.replace(/\/$/, '');
  // Validate by calling /api/me with the supplied bearer. If the token is
  // bad or the server is unreachable, fail here rather than letting the user
  // think login succeeded.
  const url = `${serverUrl}/api/me`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    let message = `login failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // ignore JSON parse errors
    }
    throw new Error(message);
  }
  const me = (await res.json()) as CurrentUserResponse;
  await saveConfig({ server: serverUrl, token });
  const role = me.isAdmin ? 'admin' : 'user';
  console.log(`Logged in to ${serverUrl} as ${me.username} (${role})`);
}
