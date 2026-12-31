'use strict';
// Big files (pictures, sound) in file storage instead of the database: any service that speaks the S3 language, such
// as Cloudflare R2. Off unless it's set up (OPENSERIAL_BUCKET_URL). A comic's chapter is about 20 MB, and room in a
// database costs many times more.
//
// withBucket(store, bucket) behaves exactly like the store it is given. That store still knows which files there are,
// how big, and when they were last needed. Only in place of a big file it keeps a note that says where the file is.
// So files saved before this was turned on still open, and small ones (chapters) stay in the database, close by.
//
// Every upload gets a random name that is never used again, so removing an old copy can't hit a new one, and the
// storage service can't tell whose file it holds. The bytes are encrypted before they come here (files.js).
//
// If this stops between the two steps, a file is left behind that nobody needs, never a note without its file.
const crypto = require('crypto');

const NOTE = 'open-serial-bucket:'; // what is kept in the database: this and the file's name in the bucket
const NOTE_MAX = 200;
const noteFor = (key) => Buffer.from(NOTE + key);
function keyIn(bytes) {
  if (!bytes || bytes.length > NOTE_MAX) return null;
  const text = bytes.toString('latin1');
  return text.startsWith(NOTE) ? text.slice(NOTE.length) : null;
}

// ---------- the S3 language: PUT, GET and DELETE, signed (AWS Signature Version 4) ----------

const sha256hex = (v) => crypto.createHash('sha256').update(v).digest('hex');
const hmac = (key, v) => crypto.createHmac('sha256', key).update(v).digest();

// The headers for one request. `headers`: more that must be signed. Names in the address must need no escaping.
function signed({ method, url, body = '', keyId, secret, region = 'auto', at = new Date(), headers = {} }) {
  const u = new URL(url);
  const time = at.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = time.slice(0, 8);
  const hash = sha256hex(body);
  const all = { host: u.host, 'x-amz-content-sha256': hash, 'x-amz-date': time, ...headers };
  const names = Object.keys(all).sort();
  const request = [method, u.pathname, '', ...names.map((n) => `${n}:${all[n]}`), '', names.join(';'), hash].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const key = [day, region, 's3', 'aws4_request'].reduce(hmac, `AWS4${secret}`);
  const signature = crypto.createHmac('sha256', key).update(['AWS4-HMAC-SHA256', time, scope, sha256hex(request)].join('\n')).digest('hex');
  const { host, ...send } = all;
  return { ...send, Authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

class Bucket {
  // url: the bucket's address, like https://<account>.r2.cloudflarestorage.com/<bucket>
  constructor({ url, key_id: keyId, secret, region = 'auto', fetch: fetchFn = globalThis.fetch, timeoutMs = 30000, wait = 300 }) {
    this.url = url.replace(/\/+$/, '');
    Object.assign(this, { keyId, secret, region, fetch: fetchFn, timeoutMs, wait });
  }

  // Tried three times: file storage is allowed to be busy now and then.
  async ask(method, key, body) {
    const url = `${this.url}/${key}`;
    let problem;
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, this.wait * i));
      try {
        const res = await this.fetch(url, { method, headers: signed({ method, url, body, keyId: this.keyId, secret: this.secret, region: this.region }), body, signal: AbortSignal.timeout(this.timeoutMs) });
        const bytes = Buffer.from(await res.arrayBuffer());
        if (res.ok) return bytes;
        if (res.status === 404 && method !== 'PUT') return null;
        problem = `status ${res.status} ${(/<Code>(\w+)<\/Code>/.exec(bytes.toString('utf8')) || [])[1] || ''}`.trim();
        if (res.status < 500 && res.status !== 429) break;
      } catch (err) { problem = err.name === 'TimeoutError' ? 'no answer in time' : (err.cause && err.cause.code) || err.message; }
    }
    throw new Error(`file storage (${method}): ${problem}`);
  }
  put(key, bytes) { return this.ask('PUT', key, bytes); }
  get(key) { return this.ask('GET', key); }
  del(key) { return this.ask('DELETE', key); }
}

// ---------- the store with a bucket ----------

function withBucket(store, bucket, { minBytes = 32768, log = () => {} } = {}) {
  // A file that can't be removed only costs room, so it never fails what somebody is doing.
  const forget = (key) => bucket.del(key).catch((err) => log('error', err));
  const own = {
    async putBlob(owner, name, bytes, opts) {
      if (bytes.length < minBytes) return store.putBlob(owner, name, bytes, opts);
      if ((await store.holdBlobs(owner, [name], { at: opts.at, stale: opts.at })).size) return 'kept';
      if ((await store.blobSpace(owner)) + opts.size > opts.max) return 'full'; // before sending it anywhere
      const key = `files/${crypto.randomBytes(24).toString('hex')}`;
      await bucket.put(key, bytes);
      let answer;
      try { answer = await store.putBlob(owner, name, noteFor(key), opts); } catch (err) { await forget(key); throw err; }
      if (answer !== 'new') await forget(key); // no room after all, or sent twice at the same moment
      return answer;
    },
    async getBlob(owner, name) {
      const bytes = await store.getBlob(owner, name);
      const key = keyIn(bytes);
      return key ? bucket.get(key) : bytes;
    },
    async delBlobs(owner, opts = {}) {
      const small = await store.delBlobs(owner, { ...opts, small: NOTE_MAX });
      const keys = small.map(keyIn).filter(Boolean);
      for (let i = 0; i < keys.length; i += 20) await Promise.all(keys.slice(i, i + 20).map(forget));
    },
  };
  return new Proxy(store, { get: (target, name) => own[name] || (typeof target[name] === 'function' ? target[name].bind(target) : target[name]) });
}

module.exports = { withBucket, Bucket, signed };
