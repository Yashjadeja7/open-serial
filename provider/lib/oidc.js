'use strict';
// Sign-in with OpenID Connect (readers 6.1–6.4): the authorization code flow with PKCE (S256 only),
// for public apps identified by their client info address. Single-use codes, access tokens bound
// to this provider, refresh tokens that change on every use, signed id_tokens, userinfo.
const { HttpError, readForm, sendJson, sendHtml, redirect, clientIp, API_CORS } = require('./http');
const { randomToken, randomId, sha256url, safeEqual } = require('./secure');
const { redirectAllowed, cspSourceFor } = require('./client-info');
const accounts = require('./accounts');
const pages = require('./pages');

const SCOPES = ['openid', 'profile', 'openserial:library', 'openserial:library-private', 'openserial:reviews', 'openserial:desk', 'openserial:publish'];
const PKCE_VALUE = /^[A-Za-z0-9\-._~]{43,128}$/;
const REQUEST_SECONDS = 1800; // time enough to sign up and put the recovery code somewhere safe

// ---------- discovery ----------

function providerInfo(cfg) {
  return {
    spec: '1.0', kind: 'account-provider', name: cfg.name, issuer: cfg.issuer,
    library: `${cfg.issuer}/api/library`, reviews: `${cfg.issuer}/api/reviews`, stats: `${cfg.issuer}/api/stats`,
    desk: `${cfg.issuer}/api/desk`, publish: `${cfg.issuer}/api/publish`,
  };
}

function openidConfiguration(cfg, signer) {
  const i = cfg.issuer;
  return {
    issuer: i,
    authorization_endpoint: `${i}/authorize`,
    token_endpoint: `${i}/token`,
    userinfo_endpoint: `${i}/userinfo`,
    revocation_endpoint: `${i}/revoke`,
    jwks_uri: `${i}/jwks.json`,
    scopes_supported: SCOPES,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: [signer.alg],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    claims_supported: ['sub', 'iss', 'aud', 'exp', 'iat', 'auth_time', 'nonce', 'name', 'picture'],
    prompt_values_supported: ['none', 'login', 'consent', 'create'],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
    request_parameter_supported: false,
    request_uri_parameter_supported: false,
    service_documentation: `${i}/about`,
  };
}

// ---------- authorize ----------

const errorPage = (ctx, res, status, text) => sendHtml(res, status, pages.message(ctx.cfg, 'This app can\'t sign you in', text));

function backToApp(res, redirectUri, params) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  redirect(res, u.href, 303);
}

async function authorize(ctx, req, res) {
  const q = new URL(req.url, ctx.cfg.issuer).searchParams;
  const one = (k) => (q.getAll(k).length > 1 ? null : q.get(k));
  const clientId = one('client_id');
  const redirectUri = one('redirect_uri');
  if (!clientId || !redirectUri) return errorPage(ctx, res, 400, 'The app didn\'t say who it is or where to send you back. Please go back to the app and try again.');
  const client = await ctx.clientInfo.load(clientId);
  if (client.error) return errorPage(ctx, res, 400, `We couldn't check the app: ${client.error}.`);
  // Never send anyone to an address the app didn't list (monetization §7, client info).
  if (!redirectAllowed(client.info, redirectUri)) return errorPage(ctx, res, 400, 'The app asked to send you to an address it doesn\'t list. To keep you safe, we stopped here.');

  const state = one('state') || undefined;
  const fail = (error, description) => backToApp(res, redirectUri, { error, error_description: description, state, iss: ctx.cfg.issuer });
  if (one('request') || one('request_uri')) return fail('request_not_supported', 'Request objects are not supported');
  if (one('response_type') !== 'code') return fail('unsupported_response_type', 'Only response_type=code is supported');
  const challenge = one('code_challenge');
  if (one('code_challenge_method') !== 'S256' || !challenge || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return fail('invalid_request', 'PKCE with code_challenge_method=S256 is required');
  const asked = String(one('scope') || '').split(' ').filter(Boolean);
  if (!asked.includes('openid')) return fail('invalid_scope', 'The openid scope is required');
  const scopes = SCOPES.filter((s) => asked.includes(s)); // unknown scopes are left out
  const nonce = one('nonce');
  if (nonce && nonce.length > 256) return fail('invalid_request', 'nonce is too long');
  if (state && state.length > 1024) return fail('invalid_request', 'state is too long');
  const prompt = String(one('prompt') || '').split(' ');

  const id = randomId('', 24);
  const pending = {
    client_id: clientId, client_name: client.info.name, redirect_uri: redirectUri, scopes, state, nonce, code_challenge: challenge,
    created: ctx.now(), expires: ctx.now() + REQUEST_SECONDS * 1000,
  };
  await ctx.store.put(`authreq:${id}`, pending, { ttl: REQUEST_SECONDS });

  const current = await accounts.currentSession(ctx, req);
  if (prompt.includes('none')) {
    if (!current) return fail('login_required', 'The reader is not signed in');
    const grants = await ctx.store.getMany((await ctx.store.setMembers(`user-grants:${current.user.id}`)).map((g) => `grant:${g}`));
    const covered = grants.some((g) => g && g.client_id === clientId && scopes.every((s) => g.scope.includes(s)) && (!scopes.includes('openserial:library-private') || current.user.settings.sync_private));
    if (!covered) return fail('consent_required', 'The reader has not allowed this app yet');
    return issueCode(ctx, res, pending, current.user, scopes, current.session.created);
  }
  if (!current && prompt.includes('create')) return redirect(res, `/signup?request=${id}`); // "Make a free account"
  if (!current || prompt.includes('login')) {
    return sendHtml(res, 200, pages.signin(ctx.cfg, { csrf: accounts.anonymousCsrf(ctx, req, res), request: id, appName: client.info.name }));
  }
  return consentPage(ctx, req, res, id, pending, current);
}

function consentPage(ctx, req, res, id, pending, current) {
  const extra = cspSourceFor(pending.redirect_uri);
  sendHtml(res, 200, pages.consent(ctx.cfg, {
    user: current.user, csrf: current.session.csrf, request: id,
    app: { client_id: pending.client_id, name: pending.client_name, website: null },
    scopes: pending.scopes, returnTo: pending.redirect_uri,
    privateRequested: pending.scopes.includes('openserial:library-private') && pending.scopes.includes('openserial:library'),
    privateAllowed: current.user.settings.sync_private,
  }), { formAction: extra ? [extra] : [] });
}

async function loadPending(ctx, id) {
  if (!id || !/^[a-z0-9]{10,40}$/.test(id)) return null;
  const pending = await ctx.store.get(`authreq:${id}`);
  return pending && pending.expires > ctx.now() ? pending : null;
}

async function authorizeContinue(ctx, req, res) {
  const id = new URL(req.url, ctx.cfg.issuer).searchParams.get('request');
  const pending = await loadPending(ctx, id);
  if (!pending) return errorPage(ctx, res, 400, 'This sign-in took too long. Please go back to the app and start again.');
  const current = await accounts.currentSession(ctx, req);
  if (!current) return redirect(res, `/signin?request=${id}`);
  consentPage(ctx, req, res, id, pending, current);
}

async function decision(ctx, req, res) {
  const form = await readForm(req);
  const current = await accounts.currentSession(ctx, req);
  if (!current) return redirect(res, '/signin');
  accounts.checkCsrf(ctx, req, form, current);
  const pending = await loadPending(ctx, form.request);
  if (!pending) return errorPage(ctx, res, 400, 'This sign-in took too long. Please go back to the app and start again.');
  await ctx.store.del(`authreq:${form.request}`); // each request is answered once
  if (form.decision !== 'allow') return backToApp(res, pending.redirect_uri, { error: 'access_denied', error_description: 'The reader said no', state: pending.state, iss: ctx.cfg.issuer });
  // The optional scope for personal links needs the reader's tick and their account setting.
  const scopes = pending.scopes.filter((s) => s !== 'openserial:library-private' || (form.private === '1' && current.user.settings.sync_private && pending.scopes.includes('openserial:library')));
  return issueCode(ctx, res, pending, current.user, scopes, current.session.created);
}

async function issueCode(ctx, res, pending, user, scopes, authTime) {
  const code = randomToken(32);
  const seconds = ctx.cfg.tokens.code_seconds;
  await ctx.store.put(`code:${sha256url(code)}`, {
    client_id: pending.client_id, client_name: pending.client_name, redirect_uri: pending.redirect_uri, code_challenge: pending.code_challenge,
    nonce: pending.nonce, user: user.id, scopes, auth_time: Math.floor(authTime / 1000), expires: ctx.now() + seconds * 1000,
  }, { ttl: seconds });
  backToApp(res, pending.redirect_uri, { code, state: pending.state, iss: ctx.cfg.issuer });
}

// ---------- tokens ----------

const tokenError = (status, error, description) => new HttpError(status, error, description);

async function createGrant(ctx, user, codeRecord) {
  const grant = {
    id: randomId('g-', 16), user: user.id, client_id: codeRecord.client_id, client_name: codeRecord.client_name,
    scope: codeRecord.scopes, created: new Date(ctx.now()).toISOString(),
  };
  await ctx.store.put(`grant:${grant.id}`, grant);
  await ctx.store.setAdd(`user-grants:${user.id}`, grant.id);
  return grant;
}

async function revokeGrant(ctx, grant) {
  await ctx.store.del(`grant:${grant.id}`);
  await ctx.store.setRemove(`user-grants:${grant.user}`, grant.id);
}

async function issueTokens(ctx, user, grant, { nonce, authTime, withIdToken }) {
  const t = Math.floor(ctx.now() / 1000);
  const scope = grant.scope.join(' ');
  const access = ctx.signer.sign({
    iss: ctx.cfg.issuer, aud: ctx.cfg.issuer, sub: user.id, client_id: grant.client_id, scope, gid: grant.id,
    iat: t, exp: t + ctx.cfg.tokens.access_seconds, jti: randomToken(12),
  }, 'at+jwt');
  const refresh = randomToken(32);
  const refreshSeconds = ctx.cfg.tokens.refresh_days * 86400;
  await ctx.store.put(`refresh:${sha256url(refresh)}`, { grant: grant.id, expires: ctx.now() + refreshSeconds * 1000 }, { ttl: refreshSeconds });
  const out = { access_token: access, token_type: 'Bearer', expires_in: ctx.cfg.tokens.access_seconds, refresh_token: refresh, scope };
  if (withIdToken) {
    out.id_token = ctx.signer.sign({
      iss: ctx.cfg.issuer, aud: grant.client_id, azp: grant.client_id, sub: user.id, iat: t, exp: t + ctx.cfg.tokens.id_seconds,
      auth_time: authTime, ...(nonce ? { nonce } : {}), ...(grant.scope.includes('profile') ? profileClaims(user) : {}),
    });
  }
  return out;
}

const profileClaims = (user) => ({ name: user.name, ...(user.picture ? { picture: user.picture } : {}) });

async function token(ctx, req, res) {
  await accounts.limit(ctx, 'token-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.token_per_ip);
  const form = await readForm(req);
  const headers = { 'Cache-Control': 'no-store', Pragma: 'no-cache' };
  if (form.grant_type === 'authorization_code') {
    const { code, redirect_uri: redirectUri, client_id: clientId, code_verifier: verifier } = form;
    if (!code || !redirectUri || !clientId || !verifier) throw tokenError(400, 'invalid_request', 'code, redirect_uri, client_id and code_verifier are required');
    if (!PKCE_VALUE.test(verifier)) throw tokenError(400, 'invalid_grant', 'code_verifier is not valid');
    const key = sha256url(code);
    const record = await ctx.store.take(`code:${key}`); // single-use: gone as soon as it's read
    if (!record) {
      // A code used twice may have been stolen: cancel what the first use gave out.
      const used = await ctx.store.get(`code-used:${key}`);
      if (used) {
        const grant = await ctx.store.get(`grant:${used.grant}`);
        if (grant) await revokeGrant(ctx, grant);
      }
      throw tokenError(400, 'invalid_grant', 'The code is not valid (it may have been used already)');
    }
    if (record.expires <= ctx.now()) throw tokenError(400, 'invalid_grant', 'The code has expired');
    if (record.client_id !== clientId || record.redirect_uri !== redirectUri) throw tokenError(400, 'invalid_grant', 'client_id or redirect_uri don\'t match the sign-in');
    if (!safeEqual(sha256url(verifier), record.code_challenge)) throw tokenError(400, 'invalid_grant', 'code_verifier doesn\'t match code_challenge');
    const user = await accounts.getUser(ctx, record.user);
    if (!user) throw tokenError(400, 'invalid_grant', 'The account no longer exists');
    const grant = await createGrant(ctx, user, record);
    await ctx.store.put(`code-used:${key}`, { grant: grant.id }, { ttl: 600 });
    return sendJson(res, 200, await issueTokens(ctx, user, grant, { nonce: record.nonce, authTime: record.auth_time, withIdToken: record.scopes.includes('openid') }), headers);
  }
  if (form.grant_type === 'refresh_token') {
    if (!form.refresh_token || !form.client_id) throw tokenError(400, 'invalid_request', 'refresh_token and client_id are required');
    return sendJson(res, 200, await refreshGrant(ctx, form), headers);
  }
  throw tokenError(400, 'unsupported_grant_type', 'grant_type must be authorization_code or refresh_token');
}

// Refresh tokens rotate: each works once (readers 6.7). Used again, the sign-in ends, since it may
// have been copied, with one exception: within `tokens.refresh_grace_seconds` of its use, the same
// app asking again with the same request (two tabs at once, or a retry after a lost answer) gets
// the *same* answer, never a second set of tokens, so a copied token still can't start its own
// chain, and the next reuse after that still ends everything.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function refreshGrant(ctx, form) {
  const key = sha256url(form.refresh_token);
  const usedKey = `refresh-used:${key}`;
  const grace = ctx.cfg.tokens.refresh_grace_seconds;
  const now = ctx.now();
  // Marked used before it's taken, atomically, so a second request at the same moment always
  // sees the first one, never an "unknown token".
  if (!(await ctx.store.add(usedKey, { at: now }, { ttl: grace + 120 }))) return reused(ctx, form, key);
  const record = await ctx.store.take(`refresh:${key}`);
  if (!record) {
    await ctx.store.del(usedKey); // never one of ours (or long gone): nothing to protect
    throw tokenError(400, 'invalid_grant', 'The refresh token is not valid');
  }
  const ttl = Math.max(60, Math.ceil((record.expires - now) / 1000));
  const mark = (extra = {}) => ctx.store.put(usedKey, { at: now, grant: record.grant, ...extra }, { ttl });
  await mark();
  const fail = async (code, description) => { await mark({ failed: true }); return tokenError(400, code, description); };
  if (record.expires <= now) throw await fail('invalid_grant', 'The refresh token has expired');
  const grant = await ctx.store.get(`grant:${record.grant}`);
  if (!grant || grant.client_id !== form.client_id) throw await fail('invalid_grant', 'The refresh token is not valid');
  const user = await accounts.getUser(ctx, grant.user);
  if (!user) throw await fail('invalid_grant', 'The account no longer exists');
  let issued = grant;
  if (form.scope) { // an app may ask for less, never more
    const asked = form.scope.split(' ');
    if (asked.some((s) => !grant.scope.includes(s))) throw await fail('invalid_scope', 'A refresh can\'t add scopes');
    issued = { ...grant, scope: grant.scope.filter((s) => asked.includes(s)) };
  }
  const out = await issueTokens(ctx, user, issued, { withIdToken: false });
  if (grace > 0) {
    await ctx.store.put(`refresh-replay:${key}`, {
      client_id: form.client_id, scope: form.scope || '', grant: grant.id, next: sha256url(out.refresh_token),
      sealed: ctx.box.seal(JSON.stringify(out), `refresh-replay:${key}`), // tokens are never stored readable
    }, { ttl: grace });
  }
  return out;
}

async function reused(ctx, form, key) {
  const grace = ctx.cfg.tokens.refresh_grace_seconds * 1000;
  for (let wait = 0; ; wait++) {
    const used = await ctx.store.get(`refresh-used:${key}`);
    const recent = used && !used.failed && grace > 0 && ctx.now() - used.at <= grace;
    if (!recent) break;
    const replay = await ctx.store.get(`refresh-replay:${key}`);
    if (replay) {
      const same = replay.client_id === form.client_id && replay.scope === (form.scope || '');
      // Only while the tokens it handed out are untouched: if the new refresh token was already
      // used, this is a third use, not a retry.
      if (same && (await ctx.store.get(`refresh:${replay.next}`)) && (await ctx.store.get(`grant:${replay.grant}`))) {
        return JSON.parse(ctx.box.open(replay.sealed, `refresh-replay:${key}`));
      }
      break;
    }
    // The first request is still being answered: wait for it (at most about two seconds).
    if (wait >= 20) throw tokenError(400, 'invalid_grant', 'This refresh token was just used. Try again.');
    await sleep(100);
  }
  // An old refresh token came back: someone may have copied it. End that sign-in everywhere.
  const used = await ctx.store.get(`refresh-used:${key}`);
  const grant = used && used.grant && (await ctx.store.get(`grant:${used.grant}`));
  if (grant) await revokeGrant(ctx, grant);
  throw tokenError(400, 'invalid_grant', 'The refresh token is not valid');
}

// ---------- using tokens ----------

// Checks "Authorization: Bearer …" for this provider's API. Tokens made for anyone else (another
// provider, an author host, or an id_token meant for an app) are refused (readers 6.4).
async function authenticate(ctx, req, scope) {
  const header = String(req.headers.authorization || '');
  const m = /^Bearer ([A-Za-z0-9\-_.~+/]+=*)$/i.exec(header);
  const challenge = (error, description) => `Bearer realm="${ctx.cfg.issuer}", error="${error}", error_description="${description}"${scope ? `, scope="${scope}"` : ''}`;
  if (!m) throw new HttpError(401, 'invalid_token', 'Sign in first: this needs an access token', { headers: { 'WWW-Authenticate': `Bearer realm="${ctx.cfg.issuer}"` } });
  let claims;
  try {
    claims = ctx.signer.verify(m[1], { typ: 'at+jwt', iss: ctx.cfg.issuer, aud: ctx.cfg.issuer, now: ctx.now() });
  } catch (err) {
    throw new HttpError(401, 'invalid_token', `The access token is not valid: ${err.message}`, { headers: { 'WWW-Authenticate': challenge('invalid_token', err.message) } });
  }
  const [grant, account] = claims.gid ? await ctx.store.getMany([`grant:${claims.gid}`, `user:${claims.sub}`]) : [];
  const user = grant && grant.user === claims.sub ? account : null;
  if (!user) throw new HttpError(401, 'invalid_token', 'This sign-in has ended. Please sign in again.', { headers: { 'WWW-Authenticate': challenge('invalid_token', 'sign-in ended') } });
  const scopes = String(claims.scope || '').split(' ');
  if (scope && !scopes.includes(scope)) throw new HttpError(403, 'insufficient_scope', `This needs the ${scope} permission`, { headers: { 'WWW-Authenticate': challenge('insufficient_scope', `needs ${scope}`) } });
  return { user, grant, claims, scopes };
}

async function userinfo(ctx, req, res) {
  const { user, scopes } = await authenticate(ctx, req, 'openid');
  sendJson(res, 200, { sub: user.id, ...(scopes.includes('profile') ? profileClaims(user) : {}) });
}

// RFC 7009: an app signing out hands back its token; the whole sign-in (grant) ends.
async function revoke(ctx, req, res) {
  await accounts.limit(ctx, 'token-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.token_per_ip);
  const form = await readForm(req);
  const t = String(form.token || '');
  let grantId = null;
  const refresh = t && (await ctx.store.get(`refresh:${sha256url(t)}`));
  if (refresh) grantId = refresh.grant;
  else {
    try { grantId = ctx.signer.verify(t, { typ: 'at+jwt', iss: ctx.cfg.issuer, aud: ctx.cfg.issuer, now: ctx.now() }).gid; } catch { /* unknown tokens are fine */ }
  }
  const grant = grantId && (await ctx.store.get(`grant:${grantId}`));
  if (grant && (!form.client_id || form.client_id === grant.client_id)) await revokeGrant(ctx, grant);
  sendJson(res, 200, {});
}

module.exports = {
  SCOPES, providerInfo, openidConfiguration, authenticate, revokeGrant, issueTokens,
  routes: {
    'GET /.well-known/openserial.json': (ctx, req, res) => sendJson(res, 200, providerInfo(ctx.cfg), { 'Cache-Control': 'public, max-age=3600' }),
    'GET /.well-known/openid-configuration': (ctx, req, res) => sendJson(res, 200, openidConfiguration(ctx.cfg, ctx.signer), { 'Cache-Control': 'public, max-age=3600' }),
    'GET /jwks.json': (ctx, req, res) => sendJson(res, 200, ctx.signer.jwks(), { 'Cache-Control': 'public, max-age=3600', 'Content-Type': 'application/jwk-set+json' }),
    'GET /authorize': authorize,
    'GET /authorize/continue': authorizeContinue,
    'POST /authorize/decision': decision,
    'POST /token': token,
    'GET /userinfo': userinfo,
    'POST /userinfo': userinfo,
    'POST /revoke': revoke,
  },
  API_CORS,
};
