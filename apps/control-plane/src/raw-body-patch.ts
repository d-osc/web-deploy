// elit's ServerRouter.parseBody reads the request stream to completion but
// discards the raw bytes. Webhook signature verification needs the exact bytes
// the sender transmitted (HMAC is byte-sensitive), so we replace parseBody with
// an equivalent implementation that stashes the original Buffer on req.rawBody.
//
// Loaded once via `import './raw-body-patch.ts'` in server.ts before any route
// handlers run.

import { ServerRouter } from '@elitjs/server';

type ParseBodyFn = (req: any) => Promise<any>;
const proto = ServerRouter.prototype as unknown as {
  parseBody: ParseBodyFn;
  __webDeployRawBodyPatched?: boolean;
};

if (!proto.__webDeployRawBodyPatched) {
  proto.__webDeployRawBodyPatched = true;
  proto.parseBody = async function (req: any): Promise<any> {
    // Read RAW BYTES first - never via req.text() - because going through
    // text decodes the body as UTF-8 and re-encoding to bytes mangles any
    // byte >= 0x80 that's not part of a valid UTF-8 sequence (replaced with
    // U+FFFD = 0xEFBFBD). Zip uploads were getting their headers corrupted
    // this way before this fix. We still need the text representation for
    // JSON / urlencoded parsing, but we decode it from the raw Buffer
    // after preserving the bytes on req.rawBody.
    //
    // Important: elit wraps Node's IncomingMessage in its own EventEmitter
    // subclass that exposes .text()/.json() but does NOT re-emit data/end
    // events. The underlying Node stream is on req._req. Falling back to
    // req.on('data') would silently never fire and the request would hang
    // forever (zip upload pending bug).
    const stream: NodeJS.ReadableStream | null =
      req && typeof req === 'object' && req._req && typeof req._req.on === 'function'
        ? req._req
        : req && typeof req.on === 'function' && typeof req.read === 'function'
          ? req
          : null;

    // Fetch-style Body mixin (Bun runtime, or polyfilled Request): use
    // arrayBuffer() to preserve raw bytes.
    if (!stream && typeof req.arrayBuffer === 'function') {
      let buf: Buffer;
      try {
        const ab = await req.arrayBuffer();
        buf = Buffer.from(ab);
      } catch {
        buf = Buffer.alloc(0);
      }
      req.rawBody = buf;
      if (buf.length === 0) return {};
      const text = buf.toString('utf8');
      const ctHeader = req.headers['content-type'];
      const ct = (Array.isArray(ctHeader) ? ctHeader[0] : ctHeader || '').toLowerCase();
      if (ct.includes('json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      }
      if (ct.includes('urlencoded')) {
        return Object.fromEntries(new URLSearchParams(text));
      }
      return text;
    }

    if (stream) {
      const clHeader = req.headers['content-length'];
      const contentLength = parseInt(
        Array.isArray(clHeader) ? clHeader[0] : clHeader || '0',
        10
      );
      if (contentLength === 0) {
        req.rawBody = Buffer.alloc(0);
        return {};
      }
      return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
        stream.on('end', () => {
          const raw = Buffer.concat(chunks);
          req.rawBody = raw;
          if (raw.length === 0) {
            resolve({});
            return;
          }
          const text = raw.toString('utf8');
          try {
            const ctHeader = req.headers['content-type'];
            const ct = (Array.isArray(ctHeader) ? ctHeader[0] : ctHeader || '').toLowerCase();
            if (
              ct.includes('json') ||
              text.trim().startsWith('{') ||
              text.trim().startsWith('[')
            ) {
              try {
                resolve(JSON.parse(text));
              } catch {
                resolve(text);
              }
            } else if (ct.includes('urlencoded')) {
              resolve(Object.fromEntries(new URLSearchParams(text)));
            } else {
              resolve(text);
            }
          } catch (err) {
            reject(err);
          }
        });
        stream.on('error', reject);
      });
    }

    // Last-resort: text() shim (corrupts binary bytes >= 0x80 but at
    // least doesn't hang). Logs a warning so we notice if some new elit
    // runtime slips through both branches above.
    console.warn('[raw-body-patch] no stream source found, falling back to text()');
    if (typeof req.text === 'function') {
      const text = await req.text().catch(() => '');
      req.rawBody = Buffer.from(text, 'utf8');
      if (!text) return {};
      const ctHeader = req.headers['content-type'];
      const ct = (Array.isArray(ctHeader) ? ctHeader[0] : ctHeader || '').toLowerCase();
      if (ct.includes('json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      }
      if (ct.includes('urlencoded')) {
        return Object.fromEntries(new URLSearchParams(text));
      }
      return text;
    }

    return {};
  };
}
