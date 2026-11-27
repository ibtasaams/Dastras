/**
 * Private documents (CNIC, selfies, certificates, dispute evidence) are never public.
 * Staff (and the uploader, for their own case) get short-lived HMAC-signed links; the file route
 * checks the signature and expiry before streaming the bytes.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const TTL_S = 10 * 60;

function sign(secret: string, key: string, exp: number): string {
  return createHmac('sha256', secret).update(`${key}|${exp}`).digest('base64url');
}

export function signedFileUrl(secret: string, key: string, apiBase = '/api/v1'): string {
  const exp = Math.floor(Date.now() / 1000) + TTL_S;
  return `${apiBase}/private-files?key=${encodeURIComponent(key)}&exp=${exp}&sig=${sign(secret, key, exp)}`;
}

export function verifySignature(secret: string, key: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const a = Buffer.from(sign(secret, key, exp));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
