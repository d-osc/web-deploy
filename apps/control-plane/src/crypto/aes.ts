import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;
  const raw = process.env.WEB_DEPLOY_ENV_SECRET;
  const source = raw ?? 'web-deploy-dev-env-secret';
  if (!raw) {
    console.warn(
      '[crypto] WEB_DEPLOY_ENV_SECRET not set — using insecure dev default. Set WEB_DEPLOY_ENV_SECRET to a stable secret in production.'
    );
  }
  // Derive a 32-byte key via SHA-256 so callers can pass any-length secret.
  cachedKey = createHash('sha256').update(source, 'utf8').digest();
  return cachedKey;
}

export function encrypt(plaintext: string): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALGO, getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, ciphertext, tag].map((b) => b.toString('base64')).join(':');
}

export function decrypt(blob: string): string {
  const [ivB64, ctB64, tagB64] = blob.split(':');
  if (!ivB64 || !ctB64 || !tagB64) throw new Error('Malformed ciphertext blob');
  const iv = Buffer.from(ivB64, 'base64');
  const ct = Buffer.from(ctB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const decipher = createDecipheriv(ALGO, getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
