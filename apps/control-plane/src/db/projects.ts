import { Database } from 'elit/database';
import type { Project } from '@web-deploy/shared-types';
import { slugify, uniqueSlug } from '../projects/slug.ts';

const db = new Database({ dir: './data/projects', language: 'ts' });

export async function listProjects(): Promise<Project[]> {
  try {
    const code = db.read('projects');
    const match = code?.match(/export const projects = (\[[\s\S]*?\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as Project[];
  } catch {
    return [];
  }
}

export async function getProject(id: string): Promise<Project | null> {
  const all = await listProjects();
  return all.find((p) => p.id === id) ?? null;
}

export async function saveProjects(projects: Project[]): Promise<void> {
  const code = `export const projects = ${JSON.stringify(projects, null, 2)};\n`;
  db.save('projects', code);
}

/**
 * One-time backfill: assign a slug to every project that lacks one. Runs on
 * server boot before serving traffic. Legacy projects (created before the
 * slug field shipped) get a slug derived from their name with uniqueness
 * enforced across all already-slugged siblings.
 *
 * Idempotent — projects with a non-empty slug are left alone. Saves the
 * projects array once at the end if any changes were made, so this is a
 * single DB write per boot even with hundreds of legacy projects.
 *
 * Defensive about malformed records: a project with name="" falls back to
 * slugify() → "project", so we never crash on bad data.
 */
export async function backfillProjectSlugs(): Promise<void> {
  const projects = await listProjects();
  let changed = false;
  // Two-pass: first collect all existing slugs (so backfills for two
  // different projects both named "demo" don't both pick "demo"), then
  // assign unique slugs in array order. Array order is stable across runs
  // because listProjects returns the file's source order.
  const taken = new Set<string>();
  for (const p of projects) {
    if (typeof p.slug === 'string' && p.slug.length > 0) taken.add(p.slug);
  }
  for (const p of projects) {
    if (typeof p.slug === 'string' && p.slug.length > 0) continue;
    const base = slugify(p.name ?? '');
    const slug = uniqueSlug(base, taken, p.id);
    taken.add(slug);
    p.slug = slug;
    changed = true;
  }
  if (changed) {
    await saveProjects(projects);
    console.log('[projects] backfilled slug field on legacy projects');
  }
}
