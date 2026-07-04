import { Resolver } from 'node:dns/promises';

const RESOLVER_SERVERS = ['1.1.1.1', '8.8.8.8'];

let shared: Resolver | null = null;

function resolver(): Resolver {
  if (shared) return shared;
  const r = new Resolver();
  try {
    r.setServers(RESOLVER_SERVERS);
  } catch {
    // fall back to system default servers
  }
  shared = r;
  return r;
}

/**
 * Look up the TXT record at `_web-deploy.<hostname>` and return the concatenated
 * first-record value. Returns null if no record is found.
 */
export async function resolveVerificationToken(hostname: string): Promise<string | null> {
  const lookup = `_web-deploy.${hostname}`;
  try {
    const records = await resolver().resolveTxt(lookup);
    if (records.length === 0) return null;
    const first = records[0];
    if (!first || first.length === 0) return null;
    return first.join('');
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === 'ENOTFOUND' || code === 'ENODATA') return null;
    throw err;
  }
}

export async function verifyHostname(
  hostname: string,
  expectedToken: string
): Promise<boolean> {
  const observed = await resolveVerificationToken(hostname);
  if (observed === null) return false;
  return observed.trim() === expectedToken.trim();
}
