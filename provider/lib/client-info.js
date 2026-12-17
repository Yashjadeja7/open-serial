'use strict';
// Reader apps identify themselves by the address of their client info file (schema/client.schema.json),
// exactly as in the connect flow (monetization §7): we fetch it, show the app's name, and only send
// readers back to an address it lists in `return_to`. No registration needed.
const { check } = require('./schema-check');

const isLocal = (u) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);

// Is this a client_id we may fetch? https only (http://localhost in development mode).
function clientIdProblem(clientId, { allowLocalhost = false } = {}) {
  let u;
  try { u = new URL(clientId); } catch { return 'client_id must be the address of the app\'s client info file'; }
  if (u.hash || u.username || u.password) return 'client_id must be a plain https address';
  if (u.protocol === 'https:') return null;
  if (allowLocalhost && u.protocol === 'http:' && isLocal(u)) return null;
  return 'client_id must use https';
}

function makeClientInfo({ fetchFile, allowLocalhost = false, cacheSeconds = 600 }) {
  const cache = new Map(); // client_id -> { info, error, until }; per process, a cache only

  async function load(clientId) {
    const hit = cache.get(clientId);
    if (hit && hit.until > Date.now()) return hit;
    let result;
    try {
      const problem = clientIdProblem(clientId, { allowLocalhost });
      if (problem) throw new Error(problem);
      const res = await fetchFile(clientId, { maxBytes: 64 * 1024, timeoutMs: 5000, allowLoopback: allowLocalhost });
      if (res.status !== 200) throw new Error(`the app's client info answered ${res.status}`);
      let info;
      try { info = JSON.parse(res.body); } catch { throw new Error('the app\'s client info is not valid JSON'); }
      let errors = check(info, 'client');
      // In development, an http://localhost app may list http://localhost addresses.
      if (allowLocalhost && errors.length && info && typeof info.client_id === 'string' && /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(info.client_id)) {
        errors = check({ ...info, client_id: info.client_id.replace(/^http:/, 'https:') }, 'client');
      }
      if (errors.length) throw new Error(`the app's client info is not valid (${errors[0]})`);
      if (info.client_id !== clientId) throw new Error('the app\'s client info names a different client_id');
      result = { info, until: Date.now() + cacheSeconds * 1000 };
    } catch (err) {
      result = { error: err.message, until: Date.now() + 30000 }; // try again soon
    }
    cache.set(clientId, result);
    if (cache.size > 1000) cache.delete(cache.keys().next().value);
    return result;
  }

  return { load, clear: () => cache.clear() };
}

// Exact match only, like the connect flow's return_to.
const redirectAllowed = (info, redirectUri) => typeof redirectUri === 'string' && Array.isArray(info.return_to) && info.return_to.includes(redirectUri);

// The Content-Security-Policy source that lets the consent form's answer go back to the app.
function cspSourceFor(redirectUri) {
  let u;
  try { u = new URL(redirectUri); } catch { return null; }
  if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
  return /^[a-z][a-z0-9+.-]*:$/i.test(u.protocol) ? u.protocol : null; // an app's own scheme, like examplereader:
}

module.exports = { makeClientInfo, clientIdProblem, redirectAllowed, cspSourceFor };
