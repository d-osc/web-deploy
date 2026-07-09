import { randomUUID } from 'node:crypto';
import { Database } from '@elitjs/database';
import type {
  AuditAction,
  AuditEvent,
  AuditLogListResponse,
} from '@web-deploy/shared-types';

/**
 * Minimal structural shape for an HTTP request that clientIp() needs. Avoids
 * binding to Node's IncomingMessage so it works uniformly with the Elit
 * request type (which carries the same headers + socket surface).
 */
interface HttpRequestLike {
  headers: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string } | null;
}

const db = new Database({ dir: './data/audit-log', language: 'ts' });

/**
 * Maximum events retained. Oldest pruned in FIFO order on append. Tuned for
 * local dev — a real prod deployment might want a separate retention job,
 * but capping at 5k keeps the TS-file DB from growing without bound.
 */
const DEFAULT_MAX_EVENTS = 5000;

function maxEvents(): number {
  const raw = Number(process.env.WEB_DEPLOY_AUDIT_LOG_MAX);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return DEFAULT_MAX_EVENTS;
}

/**
 * Input shape for logAuditEvent — everything except the schema-derived fields
 * (id, timestamp) which the helper generates. `actorUserId` null = anonymous
 * (legacy login, system poller). Routes pull `actorUserId`/`actorUsername`
 * from `ctx.req.user` (the slot authMiddleware populates).
 */
export interface AuditEventInput {
  actorUserId: string | null;
  actorUsername: string | null;
  action: AuditAction;
  projectId?: string;
  targetUserId?: string;
  targetResourceId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

/**
 * Append an event to the log. Generates id + timestamp, prunes oldest when
 * over the cap, writes atomically. Routes call this fire-and-forget — the
 * caller is expected to `.catch(console.error)` so an audit-write failure
 * never surfaces to the user (audit is observability, not transaction).
 */
export async function appendEvent(input: AuditEventInput): Promise<void> {
  const event: AuditEvent = {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    ...input,
  };
  const all = await readAll();
  all.push(event);
  // FIFO prune — keep the most recent `maxEvents()` entries. Reading the cap
  // inside append (not at module load) so test/runtime env changes take effect.
  const cap = maxEvents();
  const trimmed = all.length > cap ? all.slice(all.length - cap) : all;
  await writeAll(trimmed);
}

/**
 * Read with filters + cursor pagination. Events are returned newest-first.
 * `cursor` is the oldest timestamp from the previous page; we return events
 * strictly older than the cursor. The cursor returned for the next page is
 * the oldest timestamp in this page (or null when no more pages).
 *
 `visibleProjectIds` is an OPTIONAL allowlist of project IDs the caller can
 * see. When provided, non-matching events (those with projectId set and not
 * in the set) are filtered out unless actorUserId === viewerActorUserId.
 * When omitted, no project filter is applied (admin path).
 */
export interface ListFilter {
  projectId?: string;
  actorUserId?: string;
  /** Substring match against action, case-insensitive (e.g. "project."). */
  action?: string;
  limit?: number;
  cursor?: string;
  /**
   * Optional project-visibility allowlist for non-admin viewers. Events with
   * projectId set AND not in this set are dropped (unless the actor is the
   * viewer themselves). Empty/null means no project filter (admin).
   */
  visibleProjectIds?: Set<string> | null;
  /** Current viewer's user ID — used to allow events they triggered. */
  viewerUserId?: string;
}

export async function listEvents(filter: ListFilter): Promise<AuditLogListResponse> {
  const all = await readAll();
  // Sort newest-first. Stable on the timestamp (UUIDs aren't time-ordered).
  const sorted = [...all].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const limit = clamp(filter.limit ?? 100, 1, 500);

  const filtered = sorted.filter((e) => {
    if (filter.projectId && e.projectId !== filter.projectId) return false;
    if (filter.actorUserId && e.actorUserId !== filter.actorUserId) return false;
    if (filter.action) {
      if (!e.action.toLowerCase().includes(filter.action.toLowerCase())) return false;
    }
    // Visibility: non-admin viewer sees their own events OR events on projects
    // they can see. Events with no projectId (auth, PAT, user admin) are only
    // visible if the viewer is the actor.
    if (filter.visibleProjectIds && filter.viewerUserId) {
      const isOwnAction = e.actorUserId === filter.viewerUserId;
      const isVisibleProject =
        e.projectId !== undefined && filter.visibleProjectIds.has(e.projectId);
      if (!isOwnAction && !isVisibleProject) return false;
    }
    if (filter.cursor && e.timestamp >= filter.cursor) return false;
    return true;
  });

  const page = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  // Cursor is the oldest timestamp in this page. If there are more pages,
  // the next request passes this as cursor and we filter strictly older.
  const nextCursor = hasMore && page.length > 0
    ? page[page.length - 1]!.timestamp
    : null;

  return { events: page, nextCursor };
}

/**
 * Extract the client IP from a request. Honors x-forwarded-for (first hop)
 * when behind a TLS-terminating proxy, falls back to the TCP remote address.
 * Always optional — purely informational; no security decisions ride on it.
 */
export function clientIp(req: HttpRequestLike): string | undefined {
  const xff = req.headers['x-forwarded-for'];
  if (Array.isArray(xff) && xff.length > 0) return xff[0]?.split(',')[0]?.trim();
  if (typeof xff === 'string') return xff.split(',')[0]?.trim();
  return req.socket?.remoteAddress ?? undefined;
}

function clamp(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}

async function readAll(): Promise<AuditEvent[]> {
  try {
    const code = db.read('audit-log');
    const match = code?.match(/export const events = (\[[\s\S]*\]);/);
    if (!match || !match[1]) return [];
    return JSON.parse(match[1]) as AuditEvent[];
  } catch {
    return [];
  }
}

async function writeAll(events: AuditEvent[]): Promise<void> {
  const code = `export const events = ${JSON.stringify(events, null, 2)};\n`;
  db.save('audit-log', code);
}
