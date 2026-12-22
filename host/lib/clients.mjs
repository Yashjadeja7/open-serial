// Client info (monetization §7): the small file a reader app publishes at its client_id address,
// with its name and every address the host may send readers back to.
//
// The host fetches it to show which app is asking, and refuses any return_to it doesn't list.
// Fetching addresses chosen by strangers is risky, so: https only, no redirects, at most 32 KB,
// 5 seconds, and never to private or local network addresses (checked on the address actually
// connected to, so a DNS trick can't point it inside the server's network).
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';

const MAX_BYTES = 32 * 1024;
const TTL_OK = 10 * 60 * 1000;
const TTL_FAIL = 60 * 1000;

const blocked = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]]) blocked.addSubnet(a, p, 'ipv6');

export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (!family) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return !blocked.check(mapped[1], 'ipv4');
  return !blocked.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) return callback(new Error(`${hostname} points at a private network address`));
    if (options && options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function httpsGet(address) {
  return new Promise((resolve, reject) => {
    const req = https.get(address, { lookup: safeLookup, timeout: 5000, headers: { Accept: 'application/json', 'User-Agent': 'open-serial-host' } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`answered ${res.statusCode}`));
      }
      let size = 0;
      const chunks = [];
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_BYTES) {
          req.destroy(new Error('too large'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('took too long')));
    req.on('error', reject);
  });
}

// Is this a return address a host may send a reader to? Absolute, no fragment, and not a scheme
// that runs code or reads files. App schemes (examplereader://) are fine.
export function acceptableReturnTo(address, { dev } = {}) {
  let u;
  try {
    u = new URL(address);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (['javascript:', 'data:', 'file:', 'blob:', 'about:', 'vbscript:', 'ftp:', 'ws:', 'wss:'].includes(u.protocol)) return false;
  if (u.protocol === 'http:') return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) || Boolean(dev);
  return true;
}

// Check a client info file (schema/client.schema.json, plus the rules the schema can't express).
export function checkClientInfo(data, clientId, { dev } = {}) {
  if (!data || typeof data !== 'object') return 'is not JSON';
  if (typeof data.spec !== 'string' || !/^1\./.test(data.spec)) return 'has no "spec": "1.x"';
  if (data.kind !== 'client') return 'is not client info ("kind": "client")';
  if (data.client_id !== clientId) return 'has a different client_id from its own address';
  if (typeof data.name !== 'string' || !data.name.trim() || data.name.length > 100) return 'has no name';
  if (!Array.isArray(data.return_to) || !data.return_to.length || data.return_to.length > 50) return 'lists no return addresses';
  for (const r of data.return_to) if (typeof r !== 'string' || !acceptableReturnTo(r, { dev })) return `lists a return address that isn't allowed (${String(r).slice(0, 80)})`;
  return null;
}

export class ClientDirectory {
  // dev.outbound: { "reader.example": "http://127.0.0.1:7101/sites/reader.example" } sends requests for
  // those hosts to a local test server instead (only when the host runs in dev mode).
  constructor({ dev = null, now = () => Date.now(), fetchText = null } = {}) {
    this.dev = dev;
    this.now = now;
    this.cache = new Map();
    this.fetchText = fetchText;
  }

  async fetchRaw(clientId) {
    const u = new URL(clientId);
    const mapped = this.dev && this.dev.outbound && this.dev.outbound[u.host];
    if (mapped) {
      const res = await fetch(mapped.replace(/\/$/, '') + u.pathname + u.search, { redirect: 'error' });
      if (res.status !== 200) throw new Error(`answered ${res.status}`);
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error('too large');
      return text;
    }
    if (this.fetchText) return this.fetchText(clientId);
    if (u.protocol !== 'https:') throw new Error('client_id must be an https address');
    return httpsGet(clientId);
  }

  // Returns { info } or { error } (a sentence fragment for the error page).
  async get(clientId) {
    let u;
    try {
      u = new URL(clientId);
    } catch {
      return { error: 'client_id is not a web address' };
    }
    if (u.hash || u.username || u.password) return { error: 'client_id is not a plain web address' };
    if (u.protocol !== 'https:' && !(this.dev && this.dev.outbound && this.dev.outbound[u.host])) return { error: 'client_id must start with https://' };
    const cached = this.cache.get(clientId);
    if (cached && this.now() - cached.at < (cached.info ? TTL_OK : TTL_FAIL)) return cached.info ? { info: cached.info } : { error: cached.error };
    let result;
    try {
      const data = JSON.parse((await this.fetchRaw(clientId)).replace(/^\uFEFF/, ''));
      const problem = checkClientInfo(data, clientId, { dev: Boolean(this.dev) });
      result = problem ? { error: `The app's client info ${problem}` } : { info: { client_id: data.client_id, name: data.name.trim(), website: typeof data.website === 'string' ? data.website : null, return_to: data.return_to } };
    } catch (e) {
      result = { error: `The app's client info couldn't be loaded (${e.message})` };
    }
    if (this.cache.size > 1000) this.cache.clear();
    this.cache.set(clientId, { at: this.now(), ...result });
    return result;
  }
}
