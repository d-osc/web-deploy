import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type {
  PatListResponse,
  PatScope,
  PersonalAccessToken,
} from '@web-deploy/shared-types';

/**
 * Manage your own Personal Access Tokens. Creation is dashboard-only because
 * the raw `wdp_…` token is shown once at creation and copy-pasting from a
 * terminal is error-prone; tokens created from the dashboard Settings page
 * can be revoked from either place.
 *
 * Scopes: every PAT has `read` (always granted). Optional scopes:
 *   deploy — trigger / cancel / rollback deployments
 *   write  — change project config, env vars, members, domains
 *   admin  — user management (still requires the user to be an admin)
 *
 * Usage:
 *   web-deploy tokens list
 *   web-deploy tokens revoke <id>
 */

const ALL_SCOPES: PatScope[] = ['read', 'deploy', 'write', 'admin'];

export async function tokensCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  if (sub !== 'list' && sub !== 'revoke') {
    throw new Error('Usage: web-deploy tokens <list|revoke <id>>');
  }
  if (sub === 'list') {
    await listPats();
  } else {
    const id = argv[1];
    if (!id) throw new Error('Usage: web-deploy tokens revoke <id>');
    await revokePat(id);
  }
}

async function listPats(): Promise<void> {
  const r = await apiFetch<PatListResponse>('/api/me/tokens');
  if (isJsonMode()) {
    printJson({ tokens: r.tokens });
    return;
  }
  if (r.tokens.length === 0) {
    console.log('No tokens. Generate one from the dashboard → Settings → Personal Access Tokens.');
    return;
  }
  console.log(
    'TOKEN ID                           NAME              PREFIX     SCOPES                CREATED              LAST USED           EXPIRES'
  );
  for (const t of r.tokens) {
    console.log(formatRow(t));
  }
}

async function revokePat(id: string): Promise<void> {
  await apiFetch(`/api/me/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (isJsonMode()) {
    printJson({ revoked: id });
    return;
  }
  console.log(`Revoked ${id}`);
}

function formatRow(t: PersonalAccessToken): string {
  const cols = [
    t.id.padEnd(34),
    truncate(t.name, 16).padEnd(16),
    `${t.prefix}…`.padEnd(10),
    formatScopes(t.scopes).padEnd(20),
    fmtDate(t.createdAt).padEnd(20),
    (t.lastUsedAt ? fmtDate(t.lastUsedAt) : 'never').padEnd(19),
    t.expiresAt ? fmtDate(t.expiresAt) : 'never',
  ];
  return cols.join(' ');
}

/**
 * Render scopes as a compact comma-joined string. A PAT whose stored scopes
 * equal all four is the backfilled legacy shape — render as `all (legacy)`
 * so users can tell their pre-existing tokens apart from ones they granted
 * explicitly post-scopes.
 */
function formatScopes(scopes: PatScope[] | undefined): string {
  if (!scopes || scopes.length === 0) return 'unknown';
  if (scopes.length === ALL_SCOPES.length && ALL_SCOPES.every((s) => scopes.includes(s))) {
    return 'all (legacy)';
  }
  return scopes.join(',');
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
