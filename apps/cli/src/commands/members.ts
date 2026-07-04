import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type {
  ProjectMember,
  ProjectMemberListResponse,
  ProjectMemberRole,
} from '@web-deploy/shared-types';

/**
 * Manage project collaborators. Owners can invite (by username — invitee must
 * already have an account), change roles, and remove. Collaborators and
 * viewers see the list read-only.
 *
 * Usage:
 *   web-deploy members list <projectId>
 *   web-deploy members invite <projectId> <username> [--role owner|collaborator|viewer]
 *   web-deploy members set-role <projectId> <userId> <owner|collaborator|viewer>
 *   web-deploy members remove <projectId> <userId>
 *
 * Note: `invite` immediately adds the member if the invitee already has an
 * account. Email-based invitations aren't supported in this slice.
 */

export async function membersCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  if (!sub) {
    throw new Error(
      'Usage: web-deploy members <list | invite | set-role | remove> <projectId> ...'
    );
  }
  switch (sub) {
    case 'list':
      await listMembers(argv[1]);
      return;
    case 'invite':
      await inviteMember(argv[1], argv[2], parseRoleFlag(argv.slice(3)));
      return;
    case 'set-role':
      await setRole(argv[1], argv[2], parseRoleValue(argv[3]));
      return;
    case 'remove':
      await removeMember(argv[1], argv[2]);
      return;
    default:
      throw new Error(`Unknown members subcommand: ${sub}`);
  }
}

async function listMembers(projectId: string | undefined): Promise<void> {
  if (!projectId) throw new Error('Usage: web-deploy members list <projectId>');
  const r = await apiFetch<ProjectMemberListResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/members`
  );
  if (isJsonMode()) {
    printJson({ members: r.members });
    return;
  }
  if (r.members.length === 0) {
    console.log('No members.');
    return;
  }
  console.log('USER ID                            USERNAME          ROLE           ADDED BY');
  for (const m of r.members) {
    console.log(formatRow(m));
  }
}

async function inviteMember(
  projectId: string | undefined,
  username: string | undefined,
  role: ProjectMemberRole
): Promise<void> {
  if (!projectId || !username) {
    throw new Error(
      'Usage: web-deploy members invite <projectId> <username> [--role owner|collaborator|viewer]'
    );
  }
  const result = await apiFetch<{ member: ProjectMember }>(
    `/api/projects/${encodeURIComponent(projectId)}/members`,
    {
      method: 'POST',
      body: JSON.stringify({ username, role }),
    }
  );
  if (isJsonMode()) {
    printJson({ member: result.member });
    return;
  }
  console.log(`Added ${result.member.username} as ${result.member.role}.`);
}

async function setRole(
  projectId: string | undefined,
  userId: string | undefined,
  role: ProjectMemberRole
): Promise<void> {
  if (!projectId || !userId) {
    throw new Error('Usage: web-deploy members set-role <projectId> <userId> <owner|collaborator|viewer>');
  }
  const m = await apiFetch<ProjectMember>(
    `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
    { method: 'PATCH', body: JSON.stringify({ role }) }
  );
  if (isJsonMode()) {
    printJson({ member: m });
    return;
  }
  console.log(`${m.username} is now ${m.role}.`);
}

async function removeMember(
  projectId: string | undefined,
  userId: string | undefined
): Promise<void> {
  if (!projectId || !userId) {
    throw new Error('Usage: web-deploy members remove <projectId> <userId>');
  }
  await apiFetch(`/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
  if (isJsonMode()) {
    printJson({ removed: userId });
    return;
  }
  console.log(`Removed ${userId}.`);
}

function parseRoleFlag(args: string[]): ProjectMemberRole {
  // Accept `--role <value>` and `--role=<value>`. Default collaborator.
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--role' && i + 1 < args.length) {
      return parseRoleValue(args[i + 1]);
    }
    if (a?.startsWith('--role=')) {
      return parseRoleValue(a.slice('--role='.length));
    }
  }
  return 'collaborator';
}

function parseRoleValue(v: string | undefined): ProjectMemberRole {
  if (v === 'owner' || v === 'collaborator' || v === 'viewer') return v;
  throw new Error(
    `Role must be "owner", "collaborator", or "viewer" (got ${JSON.stringify(v)})`
  );
}

function formatRow(m: ProjectMember): string {
  const cols = [
    m.userId.padEnd(34),
    truncate(m.username, 16).padEnd(16),
    m.role.padEnd(14),
    m.addedBy,
  ];
  return cols.join(' ');
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}
