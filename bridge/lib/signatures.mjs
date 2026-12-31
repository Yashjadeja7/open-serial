// Signed requests, the way Mastodon and the apps around it sign them (HTTP Signatures, draft-cavage-12, RSA-SHA256).
// Every message between servers is signed with the key of whoever sends it; the public half is in their profile.
import crypto from 'node:crypto';

const digestOf = (body) => `SHA-256=${crypto.createHash('sha256').update(body).digest('base64')}`;
const HOURS_12 = 12 * 3600e3; // messages wait in queues, and clocks differ: Mastodon allows the same

export const newKeys = () => new Promise((ok, bad) => crypto.generateKeyPair('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }, (err, publicKey, privateKey) => (err ? bad(err) : ok({ publicKey, privateKey }))));

const lines = (names, target, values) => names.map((n) => `${n}: ${n === '(request-target)' ? target : values[n]}`).join('\n');

// The headers to add to a request to `address`.
export function sign({ method, address, body = null, keyId, privateKey, now = Date.now() }) {
  const u = new URL(address);
  const values = { host: u.host, date: new Date(now).toUTCString(), ...(body ? { digest: digestOf(body), 'content-type': 'application/activity+json' } : { accept: 'application/activity+json' }) };
  const names = ['(request-target)', ...Object.keys(values)];
  const signature = crypto.sign('RSA-SHA256', Buffer.from(lines(names, `${method.toLowerCase()} ${u.pathname}${u.search}`, values)), privateKey).toString('base64');
  return {
    Host: values.host, Date: values.date, ...(body ? { Digest: values.digest, 'Content-Type': values['content-type'] } : { Accept: values.accept }),
    Signature: `keyId="${keyId}",algorithm="rsa-sha256",headers="${names.join(' ')}",signature="${signature}"`,
  };
}

// The parts of a Signature header, or null.
export function readSignature(header) {
  const out = {};
  for (const m of String(header || '').slice(0, 8000).matchAll(/([a-zA-Z]+)=(?:"([^"]*)"|(\d+))/g)) out[m[1]] = m[2] ?? m[3];
  if (!out.keyId || !out.signature) return null;
  return { keyId: out.keyId, signature: out.signature, names: (out.headers || 'date').toLowerCase().split(' ').filter(Boolean) };
}

// Is this request what the owner of `publicKey` sent, to us, now? host: our own public name, because a proxy in front
// may have changed the header. Answers null if it is, or what's wrong.
export function problemWith({ method, url, headers, body, signature, publicKey, host, now = Date.now() }) {
  const { names } = signature;
  for (const need of ['(request-target)', 'host', 'date', 'digest']) if (!names.includes(need)) return `"${need}" isn't signed`;
  if (Math.abs(now - Date.parse(headers.date)) > HOURS_12 || !Date.parse(headers.date)) return 'the date is too far off';
  const digest = String(headers.digest || '').split(',').map((d) => d.trim()).find((d) => /^sha-256=/i.test(d));
  if (!digest || digest.slice(8) !== digestOf(body).slice(8)) return 'the text was changed on the way';
  const values = Object.fromEntries(names.map((n) => [n, n === 'host' ? host : headers[n]]));
  if (names.some((n) => n !== '(request-target)' && values[n] === undefined)) return 'a signed header is missing';
  let good = false;
  try { good = crypto.verify('RSA-SHA256', Buffer.from(lines(names, `${method.toLowerCase()} ${url}`, values)), publicKey, Buffer.from(signature.signature, 'base64')); } catch { /* not a key */ }
  return good ? null : 'the signature doesn’t fit';
}
