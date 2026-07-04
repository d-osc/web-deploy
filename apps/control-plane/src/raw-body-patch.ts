// elit's ServerRouter.parseBody reads the request stream to completion but
// discards the raw bytes. Webhook signature verification needs the exact bytes
// the sender transmitted (HMAC is byte-sensitive), so we replace parseBody with
// an equivalent implementation that stashes the original Buffer on req.rawBody.
//
// Loaded once via `import './raw-body-patch.ts'` in server.ts before any route
// handlers run.

import { ServerRouter } from 'elit/server';

type ParseBodyFn = (req: any) => Promise<any>;
const proto = ServerRouter.prototype as unknown as {
  parseBody: ParseBodyFn;
  __webDeployRawBodyPatched?: boolean;
};

if (!proto.__webDeployRawBodyPatched) {
  proto.__webDeployRawBodyPatched = true;
  proto.parseBody = async function (req: any): Promise<any> {
    // Read RAW BYTES first — never via req.text() — because going through
    // text decodes the body as UTF-8 and re-encoding to bytes mangles any
    // byte ≥ 0x80 that's not part of a valid UTF-8 sequence (replaced with
    // U+FFFD = 0xEFBFBD). Zip uploads were getting their headers corrupted
    // this way before this fix. We still need the text representation for
    // JSON / urlencoded parsing, but we decode it from the raw Buffer
    // after preserving the bytes on req.rawBody.
    if (typeof req.arrayBuffer === 'function') {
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

    const clHeader = req.headers['content-length'];
    const contentLength = parseInt(
      Array.isArray(clHeader) ? clHeader[0] : clHeader || '0',
      10
    );
    if (contentLength === 0) return {};

    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
      req.on('end', () => {
        const raw = Buffer.concat(chunks);
        req.rawBody = raw;
        const text = raw.toString('utf8');
        try {
          const ct = req.headers['content-type'] || '';
          if (ct.includes('json')) {
            resolve(text ? JSON.parse(text) : {});
          } else if (ct.includes('urlencoded')) {
            resolve(Object.fromEntries(new URLSearchParams(text)));
          } else {
            resolve(text);
          }
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  };
}
