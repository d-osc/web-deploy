import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { AuditLogListResponse } from '@web-deploy/shared-types';

/**
 * web-deploy audit-log [--project <id>] [--action <substring>] [--actor <userId>]
 *                      [--limit N] [--cursor <ISO>]
 *
 * Lists audit events. Server enforces visibility: admins see all events;
 * non-admins see their own events + events on projects they can access.
 *
 * Filters are server-side. `--actor` takes a user id (not username) because
 * that's what the API accepts — see the dashboard's filter bar for a more
 * discoverable (but less precise) UX.
 *
 * Output is TSV (timestamp, actor, action, project, ip) by default; pass
 * --json for structured output suitable for piping into jq.
 */
export async function auditLogCommand(argv: string[]): Promise<void> {
  let projectId: string | undefined;
  let action: string | undefined;
  let actor: string | undefined;
  let limit: number | undefined;
  let cursor: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--project') {
      projectId = argv[++i];
      if (!projectId) throw new Error('--project requires a value');
    } else if (a?.startsWith('--project=')) {
      projectId = a.slice('--project='.length);
    } else if (a === '--action') {
      action = argv[++i];
      if (!action) throw new Error('--action requires a value');
    } else if (a?.startsWith('--action=')) {
      action = a.slice('--action='.length);
    } else if (a === '--actor') {
      actor = argv[++i];
      if (!actor) throw new Error('--actor requires a value');
    } else if (a?.startsWith('--actor=')) {
      actor = a.slice('--actor='.length);
    } else if (a === '--limit') {
      const v = argv[++i];
      if (!v) throw new Error('--limit requires a value');
      limit = Number(v);
      if (!Number.isFinite(limit) || limit <= 0) {
        throw new Error('--limit must be a positive number');
      }
    } else if (a?.startsWith('--limit=')) {
      limit = Number(a.slice('--limit='.length));
      if (!Number.isFinite(limit) || limit <= 0) {
        throw new Error('--limit must be a positive number');
      }
    } else if (a === '--cursor') {
      cursor = argv[++i];
      if (!cursor) throw new Error('--cursor requires a value');
    } else if (a?.startsWith('--cursor=')) {
      cursor = a.slice('--cursor='.length);
    } else if (a) {
      throw new Error(`Unexpected argument: ${a}`);
    }
  }

  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  if (action) params.set('action', action);
  if (actor) params.set('actorUserId', actor);
  if (limit !== undefined) params.set('limit', String(limit));
  if (cursor) params.set('cursor', cursor);
  const qs = params.toString() ? `?${params.toString()}` : '';

  const r = await apiFetch<AuditLogListResponse>(`/api/audit-log${qs}`);

  if (isJsonMode()) {
    printJson({ events: r.events, nextCursor: r.nextCursor });
    return;
  }

  if (r.events.length === 0) {
    console.log('(no audit events match)');
    return;
  }

  // Fixed-width TSV: timestamp (sliced to 19 chars) | actor | action | target | project | ip
  console.log('TIMESTAMP\tACTOR\tACTION\tTARGET\tPROJECT\tIP');
  for (const e of r.events) {
    const ts = e.timestamp.replace('T', ' ').slice(0, 19);
    const actor = e.actorUsername ?? 'system';
    const target = summarizeTarget(e);
    const project = e.projectId ?? '-';
    const ip = e.ipAddress ?? '-';
    console.log(`${ts}\t${actor}\t${e.action}\t${target}\t${project}\t${ip}`);
  }
  if (r.nextCursor) {
    console.log(`\n(more — pass --cursor ${r.nextCursor})`);
  }
}

/**
 * Squeeze the most identifiable field out of metadata for the TSV view.
 * Mirrors the dashboard's formatTarget but as a single-line string.
 */
function summarizeTarget(e: {
  metadata?: Record<string, unknown>;
  targetResourceId?: string;
}): string {
  const md = e.metadata ?? {};
  if (typeof md.hostname === 'string') return md.hostname;
  if (typeof md.name === 'string') return md.name;
  if (Array.isArray(md.keys)) return `${(md.keys as unknown[]).length} var(s)`;
  if (typeof md.inviteeUsername === 'string') return `@${md.inviteeUsername}`;
  if (typeof md.from === 'string' && typeof md.to === 'string') {
    return `${md.from}->${md.to}`;
  }
  if (e.targetResourceId) return e.targetResourceId.slice(0, 8);
  return '-';
}
