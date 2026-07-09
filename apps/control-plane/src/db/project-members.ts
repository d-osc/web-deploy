import { randomUUID } from 'node:crypto';
import { Database } from '@elitjs/database';
import type { ProjectMember, ProjectMemberRole } from '@web-deploy/shared-types';

const db = new Database({ dir: './data/project-members', language: 'ts' });

/**
 * Stored shape. The publicly-exposed `ProjectMember` joins in username /
 * displayName / avatarUrl from the users table at read time — those fields
 * are denormalized for display only and never written here.
 */
export interface StoredMember {
  id: string;
  projectId: string;
  userId: string;
  role: ProjectMemberRole;
  addedBy: string;
  createdAt: string;
}

export async function listMembers(projectId: string): Promise<StoredMember[]> {
  const all = await readAll();
  return all.filter((m) => m.projectId === projectId);
}

export async function getMember(
  projectId: string,
  userId: string
): Promise<StoredMember | null> {
  const all = await readAll();
  return (
    all.find((m) => m.projectId === projectId && m.userId === userId) ?? null
  );
}

export async function addMember(
  projectId: string,
  userId: string,
  role: ProjectMemberRole,
  addedBy: string
): Promise<StoredMember> {
  const all = await readAll();
  const existing = all.find(
    (m) => m.projectId === projectId && m.userId === userId
  );
  if (existing) {
    // Re-adding an existing member just promotes/updates their role.
    const next: StoredMember = { ...existing, role, addedBy };
    const idx = all.indexOf(existing);
    all[idx] = next;
    await writeAll(all);
    return next;
  }
  const member: StoredMember = {
    id: randomUUID(),
    projectId,
    userId,
    role,
    addedBy,
    createdAt: new Date().toISOString(),
  };
  await writeAll([...all, member]);
  return member;
}

export async function updateRole(
  projectId: string,
  userId: string,
  role: ProjectMemberRole
): Promise<boolean> {
  const all = await readAll();
  const idx = all.findIndex(
    (m) => m.projectId === projectId && m.userId === userId
  );
  if (idx === -1) return false;
  const existing = all[idx];
  if (!existing) return false;
  all[idx] = { ...existing, role };
  await writeAll(all);
  return true;
}

export async function removeMember(
  projectId: string,
  userId: string
): Promise<boolean> {
  const all = await readAll();
  const next = all.filter(
    (m) => !(m.projectId === projectId && m.userId === userId)
  );
  if (next.length === all.length) return false;
  await writeAll(next);
  return true;
}

export async function removeAllMembersForProject(
  projectId: string
): Promise<void> {
  const all = await readAll();
  await writeAll(all.filter((m) => m.projectId !== projectId));
}

/** All project IDs the user has access to (as owner or collaborator). */
export async function listProjectIdsForUser(
  userId: string
): Promise<string[]> {
  const all = await readAll();
  return all.filter((m) => m.userId === userId).map((m) => m.projectId);
}

async function readAll(): Promise<StoredMember[]> {
  try {
    const code = db.read('members');
    const match = code?.match(/export const members = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as StoredMember[];
  } catch {
    return [];
  }
}

async function writeAll(members: StoredMember[]): Promise<void> {
  const code = `export const members = ${JSON.stringify(members, null, 2)};\n`;
  db.save('members', code);
}

export type { ProjectMember, ProjectMemberRole };
