// Small security helpers, built on Node's crypto only.
//
// - random secrets (personal links, codes, tokens) and how they are stored (only a hash is kept)
// - constant-time comparison
// - PKCE S256 (monetization §7, rule 7.1)
// - password hashing with scrypt
// - recovery codes that people can read aloud and type (monetization 7.6)
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

// A random secret, base64url. 24 bytes = 192 bits (the spec asks for at least 128, monetization 6.4).
export const randomSecret = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

// What the store keeps instead of a secret: anyone who reads the data files still can't use the links.
export const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('base64url');

export const hmac = (key, value) => crypto.createHmac('sha256', String(key)).update(String(value)).digest('base64url');

// Compare two strings without leaking, through timing, how much of them matched.
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

// ---------- PKCE (RFC 7636), S256 only ----------

export const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
export const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export const pkceChallenge = (verifier) => crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');

export function verifyPkce(verifier, challenge) {
  if (typeof verifier !== 'string' || !VERIFIER.test(verifier)) return false;
  if (typeof challenge !== 'string' || !CHALLENGE.test(challenge)) return false;
  return safeEqual(pkceChallenge(verifier), challenge);
}

// ---------- passwords ----------

const DEFAULT_COST = 32768; // scrypt N: about 50-100 ms per check on a typical server

export async function hashPassword(password, cost = DEFAULT_COST) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(String(password).normalize('NFKC'), salt, 32, { N: cost, r: 8, p: 1, maxmem: 256 * cost * 8 + 1024 * 1024 });
  return `scrypt$${cost}$8$1$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function checkPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, expected] = parts;
  const N = Number(n), R = Number(r), P = Number(p);
  const key = await scryptAsync(String(password).normalize('NFKC'), Buffer.from(salt, 'base64url'), 32, { N, r: R, p: P, maxmem: 256 * N * R + 1024 * 1024 });
  const want = Buffer.from(expected, 'base64url');
  return want.length === key.length && crypto.timingSafeEqual(want, key);
}

// A password check that always costs the same, for sign-ins with an unknown email
// (so timing can't reveal which emails have accounts).
let dummyHash = null;
export async function checkPasswordOrDummy(password, stored, cost) {
  if (stored) return checkPassword(password, stored);
  dummyHash = dummyHash || (await hashPassword('not-a-real-password', cost));
  await checkPassword(password, dummyHash);
  return false;
}

// ---------- recovery codes ----------
// 16 characters from an alphabet without look-alikes (Crockford base32), shown as XXXX-XXXX-XXXX-XXXX:
// 80 random bits. Typing mistakes between O/0 and I/L/1 are forgiven.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function newRecoveryCode() {
  const bytes = crypto.randomBytes(16);
  let s = '';
  for (const b of bytes) s += ALPHABET[b % 32]; // 256 is a multiple of 32, so no bias
  return s.match(/.{4}/g).join('-');
}

export function normalizeRecoveryCode(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

// ---------- secrets the host must be able to show again ----------
// A personal link must be given back unchanged (Restore, and joining a new purchase to an existing
// copy, monetization 7.4 and 7.6), so it can't be stored as a hash only. It is stored encrypted
// with a key derived from the host's own secret (keep that secret outside the data folder:
// OPEN_SERIAL_HOST_SECRET), plus a hash for looking it up.
function keyFrom(hostSecret, purpose) {
  return Buffer.from(crypto.hkdfSync('sha256', Buffer.from(String(hostSecret)), Buffer.alloc(0), Buffer.from(purpose), 32));
}

export function seal(hostSecret, purpose, plaintext) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFrom(hostSecret, purpose), iv);
  const body = Buffer.concat([c.update(String(plaintext), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
}

export function unseal(hostSecret, purpose, sealed) {
  const [iv, tag, body] = String(sealed || '').split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(hostSecret, purpose), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}
