import { requireConfig } from './config.js';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const cfg = await requireConfig();
  const url = `${cfg.server.replace(/\/$/, '')}${path}`;
  const headers = new Headers(init?.headers);
  headers.set('Authorization', `Bearer ${cfg.token}`);
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let message = `request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // ignore JSON parse errors
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function openLogsStream(deploymentId: string): Promise<WebSocket> {
  const cfg = await requireConfig();
  const base = cfg.server.replace(/^http/, 'ws').replace(/\/$/, '');
  const url =
    `${base}/api/logs/stream` +
    `?deploymentId=${encodeURIComponent(deploymentId)}` +
    `&token=${encodeURIComponent(cfg.token)}`;
  return new WebSocket(url);
}
