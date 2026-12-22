'use strict';
// Small security helpers: random ids, password hashing, constant-time comparison,
// and encryption at rest for private addresses (readers 7.3).
const crypto = require('crypto');

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const randomToken = (bytes = 32) => b64url(crypto.randomBytes(bytes));
const sha256 = (data) => crypto.createHash('sha256').update(data).digest();
const sha256url = (data) => b64url(sha256(data));
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest('base64url');

// Ids made of lowercase letters and digits only, so they are safe in paths, file names and HTML.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
function randomId(prefix = '', length = 16) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]; // 256 is a multiple of 32: no bias
  return prefix + out;
}

// Compares two secrets in constant time, whatever their lengths.
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  return crypto.timingSafeEqual(sha256(a), sha256(b)) && a.length === b.length;
}

// ---------- passwords (scrypt) ----------

const scrypt = (password, salt, n, keylen) =>
  new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, { N: n, r: 8, p: 1, maxmem: 256 * n * 8 + 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });

// Stored as "scrypt$N$salt$hash" so the cost can be raised later without breaking old accounts.
async function hashPassword(password, n = 32768) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password).normalize('NFC'), salt, n, 32);
  return `scrypt$${n}$${b64url(salt)}$${b64url(key)}`;
}

async function verifyPassword(password, stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
  const n = Number(parts[1]);
  if (!Number.isInteger(n) || n < 2 || n > 1048576 || (n & (n - 1)) !== 0) return false;
  const expected = Buffer.from(parts[3], 'base64url');
  const key = await scrypt(String(password).normalize('NFC'), Buffer.from(parts[2], 'base64url'), n, expected.length);
  return crypto.timingSafeEqual(key, expected);
}

// ---------- encryption at rest (AES-256-GCM) ----------

// keys: [{ id, key: <base64 of 32 bytes> }]; the first one encrypts, any of them decrypts (for key rotation).
// `context` (the account id) is bound to the ciphertext, so a sealed value can't be moved to another account.
function makeBox(keys) {
  if (!Array.isArray(keys) || !keys.length) throw new Error('No encryption key for private addresses');
  const byId = new Map();
  for (const k of keys) {
    const raw = Buffer.from(String(k.key), 'base64');
    if (raw.length !== 32) throw new Error(`Encryption key "${k.id}" must be 32 bytes (base64)`);
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(String(k.id))) throw new Error('Encryption key ids must be short letters and digits');
    byId.set(String(k.id), raw);
  }
  const currentId = String(keys[0].id);
  return {
    seal(plaintext, context) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', byId.get(currentId), iv);
      cipher.setAAD(Buffer.from(`openserial-private:${context}`));
      const ct = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
      return `v1.${currentId}.${b64url(iv)}.${b64url(ct)}.${b64url(cipher.getAuthTag())}`;
    },
    open(sealed, context) {
      const parts = String(sealed).split('.');
      if (parts.length !== 5 || parts[0] !== 'v1' || !byId.has(parts[1])) throw new Error('Unknown sealed value');
      const decipher = crypto.createDecipheriv('aes-256-gcm', byId.get(parts[1]), Buffer.from(parts[2], 'base64url'));
      decipher.setAAD(Buffer.from(`openserial-private:${context}`));
      decipher.setAuthTag(Buffer.from(parts[4], 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8');
    },
  };
}

// JSON with sorted keys, so the same content always gives the same text (used for version tags).
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

module.exports = { b64url, randomToken, randomId, sha256, sha256url, hmac, safeEqual, hashPassword, verifyPassword, makeBox, canonicalJson };
