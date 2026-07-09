import { randomUUID } from 'node:crypto';
import { Database } from '@elitjs/database';
import type {
  Invitation,
  InvitationStatus,
  ProjectMemberRole,
} from '@web-deploy/shared-types';

const db = new Database({ dir: './data/invitations', language: 'ts' });

/**
 * Stored shape. `projectName` and `inviterUsername` are denormalized at
 * creation time so we can render invitation lists without joining — the
 * invitee sees them in their Settings page even if the project/inviter is
 * later renamed or deleted (the invitation just becomes dangling).
 */
interface StoredInvitation {
  id: string;
  projectId: string;
  projectName: string;
  inviterUserId: string;
  inviterUsername: string;
  inviteeUsername: string;
  role: ProjectMemberRole;
  status: InvitationStatus;
  createdAt: string;
}

export interface CreateInvitationInput {
  projectId: string;
  projectName: string;
  inviterUserId: string;
  inviterUsername: string;
  inviteeUsername: string;
  role: ProjectMemberRole;
}

/**
 * Create a pending invitation. Idempotency: at most one pending invitation
 * per (projectId, inviteeUsername) — re-inviting revives a declined/revoked
 * one back to pending rather than creating a duplicate.
 */
export async function createInvitation(
  input: CreateInvitationInput
): Promise<StoredInvitation> {
  const all = await readAll();
  const existingIdx = all.findIndex(
    (inv) =>
      inv.projectId === input.projectId &&
      inv.inviteeUsername.toLowerCase() ===
        input.inviteeUsername.toLowerCase()
  );
  if (existingIdx !== -1) {
    const existing = all[existingIdx];
    if (!existing) throw new Error('inconsistent invitations db');
    const revived: StoredInvitation = {
      ...existing,
      projectName: input.projectName,
      inviterUserId: input.inviterUserId,
      inviterUsername: input.inviterUsername,
      role: input.role,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    all[existingIdx] = revived;
    await writeAll(all);
    return revived;
  }
  const inv: StoredInvitation = {
    id: randomUUID(),
    projectId: input.projectId,
    projectName: input.projectName,
    inviterUserId: input.inviterUserId,
    inviterUsername: input.inviterUsername,
    inviteeUsername: input.inviteeUsername,
    role: input.role,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  await writeAll([...all, inv]);
  return inv;
}

export async function getInvitation(id: string): Promise<StoredInvitation | null> {
  const all = await readAll();
  return all.find((inv) => inv.id === id) ?? null;
}

/** Pending invitations addressed to a username (case-insensitive). */
export async function listPendingForUser(
  username: string
): Promise<StoredInvitation[]> {
  const all = await readAll();
  const lower = username.toLowerCase();
  return all.filter(
    (inv) =>
      inv.inviteeUsername.toLowerCase() === lower && inv.status === 'pending'
  );
}

export async function listPendingForProject(
  projectId: string
): Promise<StoredInvitation[]> {
  const all = await readAll();
  return all.filter(
    (inv) => inv.projectId === projectId && inv.status === 'pending'
  );
}

async function setStatus(
  id: string,
  status: InvitationStatus
): Promise<StoredInvitation | null> {
  const all = await readAll();
  const idx = all.findIndex((inv) => inv.id === id);
  if (idx === -1) return null;
  const existing = all[idx];
  if (!existing) return null;
  all[idx] = { ...existing, status };
  await writeAll(all);
  return all[idx];
}

export async function accept(
  id: string
): Promise<StoredInvitation | null> {
  return setStatus(id, 'accepted');
}

export async function decline(
  id: string
): Promise<StoredInvitation | null> {
  return setStatus(id, 'declined');
}

export async function revoke(
  id: string
): Promise<StoredInvitation | null> {
  return setStatus(id, 'revoked');
}

export async function removePendingForProject(
  projectId: string
): Promise<void> {
  const all = await readAll();
  await writeAll(
    all.filter(
      (inv) => !(inv.projectId === projectId && inv.status === 'pending')
    )
  );
}

function toPublic(inv: StoredInvitation): Invitation {
  return { ...inv };
}

async function readAll(): Promise<StoredInvitation[]> {
  try {
    const code = db.read('invitations');
    const match = code?.match(/export const invitations = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as StoredInvitation[];
  } catch {
    return [];
  }
}

async function writeAll(invitations: StoredInvitation[]): Promise<void> {
  const code = `export const invitations = ${JSON.stringify(invitations, null, 2)};\n`;
  db.save('invitations', code);
}

export { toPublic as toPublicInvitation };
export type { StoredInvitation };
