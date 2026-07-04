import type { IncomingMessage, ServerResponse } from 'node:http';

interface CorsOptions {
  origin?: string | string[];
  methods?: string[];
  credentials?: boolean;
}

// Express-style signature (req, res, next) — Elit 3.7.0's toMiddleware
// routes 3-arg functions through ctx.req/ctx.res with explicit next control.
export function cors(options: CorsOptions = {}) {
  const {
    origin = '*',
    methods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    credentials = true,
  } = options;

  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const requestOrigin = req.headers.origin;
    const originHeader = Array.isArray(requestOrigin) ? requestOrigin[0] : requestOrigin ?? '';
    const allowOrigin = Array.isArray(origin)
      ? (origin.includes(originHeader) ? originHeader : '')
      : origin;

    if (allowOrigin) res.setHeader('Access-Control-Allow-Origin', allowOrigin);
    res.setHeader('Access-Control-Allow-Methods', methods.join(', '));
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (credentials) res.setHeader('Access-Control-Allow-Credentials', 'true');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    next();
  };
}
