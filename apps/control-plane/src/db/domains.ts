import { randomUUID } from 'node:crypto';
import { Database } from 'elit/database';
import type { Domain, DomainStatus, SslStatus } from '@web-deploy/shared-types';

const db = new Database({ dir: './data/domains', language: 'ts' });

export async function listDomainsByProject(projectId: string): Promise<Domain[]> {
  const all = await readAll();
  return all.filter((d) => d.projectId === projectId);
}

export async function deleteDomainsByProject(projectId: string): Promise<Domain[]> {
  const all = await readAll();
  const removed = all.filter((d) => d.projectId === projectId);
  await writeAll(all.filter((d) => d.projectId !== projectId));
  return removed;
}

export async function listVerifiedDomainsByProject(
  projectId: string
): Promise<Domain[]> {
  const all = await readAll();
  return all.filter(
    (d) => d.projectId === projectId && d.status === 'verified'
  );
}

export async function findDomainByHostname(
  hostname: string
): Promise<Domain | null> {
  const all = await readAll();
  return all.find((d) => d.hostname.toLowerCase() === hostname.toLowerCase()) ?? null;
}

export async function getDomain(id: string): Promise<Domain | null> {
  const all = await readAll();
  return all.find((d) => d.id === id) ?? null;
}

export async function createDomain(
  projectId: string,
  hostname: string
): Promise<Domain> {
  const all = await readAll();
  const now = new Date().toISOString();
  const domain: Domain = {
    id: randomUUID(),
    projectId,
    hostname,
    type: 'custom',
    status: 'pending',
    sslStatus: 'pending',
    verificationToken: randomToken(),
    createdAt: now,
  };
  await writeAll([...all, domain]);
  return domain;
}

export async function updateDomain(
  id: string,
  patch: Partial<Pick<Domain, 'status' | 'sslStatus' | 'errorMessage' | 'verifiedAt'>>
): Promise<Domain | null> {
  const all = await readAll();
  const idx = all.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  const existing = all[idx];
  if (!existing) return null;
  const next: Domain = { ...existing, ...patch };
  all[idx] = next;
  await writeAll(all);
  return next;
}

export async function deleteDomain(id: string): Promise<void> {
  const all = await readAll();
  await writeAll(all.filter((d) => d.id !== id));
}

async function readAll(): Promise<Domain[]> {
  try {
    const code = db.read('domains');
    const match = code?.match(/export const domains = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as Domain[];
  } catch {
    return [];
  }
}

async function writeAll(domains: Domain[]): Promise<void> {
  const code = `export const domains = ${JSON.stringify(domains, null, 2)};\n`;
  db.save('domains', code);
}

function randomToken(): string {
  return `wd-verify-${randomUUID().replace(/-/g, '').slice(0, 24)}`;
}

export type { DomainStatus, SslStatus };
