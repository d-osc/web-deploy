import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { User, UserListResponse } from '@web-deploy/shared-types';

/**
 * Instance-wide user administration (admin-only). The server enforces the
 * admin check; non-admins get a clean 403.
 *
 * Usage:
 *   web-deploy users list
 *   web-deploy users set-admin <id> [--off]      # promote (default) or demote
 *   web-deploy users activate <id>
 *   web-deploy users deactivate <id>
 */

export async function usersCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  if (!sub) {
    throw new Error(
      'Usage: web-deploy users <list | set-admin <id> [--off] | activate <id> | deactivate <id>>'
    );
  }
  switch (sub) {
    case 'list':
      await listUsers();
      return;
    case 'set-admin':
      await setAdmin(argv[1], !argv.includes('--off'));
      return;
    case 'activate':
      await setUserActive(argv[1], true);
      return;
    case 'deactivate':
      await setUserActive(argv[1], false);
      return;
    default:
      throw new Error(`Unknown users subcommand: ${sub}`);
  }
}

async function listUsers(): Promise<void> {
  const r = await apiFetch<UserListResponse>('/api/users');
  if (isJsonMode()) {
    printJson({ users: r.users });
    return;
  }
  if (r.users.length === 0) {
    console.log('No users yet.');
    return;
  }
  console.log('ID                                 USERNAME          PROVIDER  ROLE    STATUS   LAST LOGIN');
  for (const u of r.users) {
    console.log(formatRow(u));
  }
}

async function setAdmin(id: string | undefined, isAdmin: boolean): Promise<void> {
  if (!id) throw new Error('Usage: web-deploy users set-admin <id> [--off]');
  const u = await apiFetch<User>(`/api/users/${encodeURIComponent(id)}/admin`, {
    method: 'POST',
    body: JSON.stringify({ isAdmin }),
  });
  if (isJsonMode()) {
    printJson({ user: u });
    return;
  }
  console.log(`${u.username} is now ${u.isAdmin ? 'an admin' : 'a regular user'}.`);
}

async function setUserActive(id: string | undefined, active: boolean): Promise<void> {
  if (!id) {
    throw new Error(`Usage: web-deploy users ${active ? 'activate' : 'deactivate'} <id>`);
  }
  const endpoint = active ? 'activate' : 'deactivate';
  const u = await apiFetch<User>(`/api/users/${encodeURIComponent(id)}/${endpoint}`, {
    method: 'POST',
  });
  if (isJsonMode()) {
    printJson({ user: u });
    return;
  }
  console.log(`${u.username} is now ${u.active ? 'active' : 'inactive'}.`);
}

function formatRow(u: User): string {
  const cols = [
    u.id.padEnd(34),
    truncate(u.username, 16).padEnd(16),
    u.oauthProvider.padEnd(9),
    (u.isAdmin ? 'admin' : 'user').padEnd(7),
    (u.active ? 'active' : 'inactive').padEnd(8),
    u.lastLoginAt ? fmtDate(u.lastLoginAt) : 'never',
  ];
  return cols.join(' ');
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
