'use strict';
// Signed tokens (JSON Web Tokens) with node:crypto only: ES256 (default), EdDSA (Ed25519) or RS256.
// Used for id_tokens (proof of sign-in for the app) and access tokens (for this provider's own API).
const crypto = require('crypto');
const { b64url, sha256url } = require('./secure');

const ALGS = {
  ES256: { generate: () => crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }), hash: 'sha256', options: { dsaEncoding: 'ieee-p1363' } },
  EdDSA: { generate: () => crypto.generateKeyPairSync('ed25519'), hash: null, options: {} },
  RS256: { generate: () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), hash: 'sha256', options: {} },
};

function algOf(jwk) {
  if (jwk.kty === 'EC' && jwk.crv === 'P-256') return 'ES256';
  if (jwk.kty === 'OKP' && jwk.crv === 'Ed25519') return 'EdDSA';
  if (jwk.kty === 'RSA') return 'RS256';
  throw new Error(`Unsupported signing key type ${jwk.kty}/${jwk.crv}`);
}

// RFC 7638 thumbprint: a key id that anyone can recompute from the public key.
function thumbprint(pub) {
  const members = pub.kty === 'EC' ? ['crv', 'kty', 'x', 'y'] : pub.kty === 'OKP' ? ['crv', 'kty', 'x'] : ['e', 'kty', 'n'];
  return sha256url(JSON.stringify(Object.fromEntries(members.map((m) => [m, pub[m]]))));
}

// A new private key as a JWK (what goes in the secrets file or the OPENSERIAL_SIGNING_KEY variable).
function generateSigningKey(alg = 'ES256') {
  if (!ALGS[alg]) throw new Error(`Unknown signing algorithm ${alg}`);
  return ALGS[alg].generate().privateKey.export({ format: 'jwk' });
}

// privateJwks: [jwk, …]; the first one signs, all are published (so tokens signed before a key
// change still check out).
function makeSigner(privateJwks) {
  if (!privateJwks.length) throw new Error('No signing key');
  const keys = privateJwks.map((jwk) => {
    const privateKey = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
    const pub = crypto.createPublicKey(privateKey).export({ format: 'jwk' });
    const alg = algOf(pub);
    return { alg, kid: thumbprint(pub), privateKey, publicKey: crypto.createPublicKey(privateKey), jwk: { ...pub, kid: thumbprint(pub), alg, use: 'sig' } };
  });
  const byKid = new Map(keys.map((k) => [k.kid, k]));
  const current = keys[0];

  function sign(payload, typ = 'JWT') {
    const header = { alg: current.alg, typ, kid: current.kid };
    const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
    const sig = crypto.sign(ALGS[current.alg].hash, Buffer.from(input), { key: current.privateKey, ...ALGS[current.alg].options });
    return `${input}.${b64url(sig)}`;
  }

  // Checks signature, type, issuer, audience and time. Throws an Error with a plain reason.
  function verify(token, { typ, iss, aud, now = Date.now(), leeway = 60 } = {}) {
    if (typeof token !== 'string' || token.length > 8192) throw new Error('not a token');
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('not a token');
    let header;
    let payload;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw new Error('not a token');
    }
    const key = byKid.get(header.kid);
    // The key decides the algorithm, never the token (so "alg: none" and key-confusion tricks fail).
    if (!key || header.alg !== key.alg) throw new Error('signed with an unknown key');
    const ok = crypto.verify(ALGS[key.alg].hash, Buffer.from(`${parts[0]}.${parts[1]}`), { key: key.publicKey, ...ALGS[key.alg].options }, Buffer.from(parts[2], 'base64url'));
    if (!ok) throw new Error('bad signature');
    if (typ && header.typ !== typ) throw new Error(`wrong token type (${header.typ})`);
    if (iss && payload.iss !== iss) throw new Error('issued by someone else');
    if (aud && !(Array.isArray(payload.aud) ? payload.aud.includes(aud) : payload.aud === aud)) throw new Error('issued for a different audience');
    const t = Math.floor(now / 1000);
    if (typeof payload.exp !== 'number' || payload.exp + leeway < t) throw new Error('expired');
    if (typeof payload.nbf === 'number' && payload.nbf - leeway > t) throw new Error('not valid yet');
    return payload;
  }

  return { sign, verify, alg: current.alg, jwks: () => ({ keys: keys.map((k) => k.jwk) }) };
}

// Checks a token against a published key set (what a reader app does with the id_token).
function verifyWithJwks(token, jwks) {
  const [h, p, s] = token.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  if (!jwk || jwk.alg !== header.alg) return null;
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify(ALGS[jwk.alg].hash, Buffer.from(`${h}.${p}`), { key, ...ALGS[jwk.alg].options }, Buffer.from(s, 'base64url'));
  return ok ? JSON.parse(Buffer.from(p, 'base64url').toString('utf8')) : null;
}

module.exports = { makeSigner, generateSigningKey, verifyWithJwks, thumbprint, ALGS };
