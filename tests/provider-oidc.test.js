'use strict';
// Sign-in at the reference account provider (readers 6.1-6.4, 9.1, 9.5): discovery, PKCE, codes,
// return addresses, consent, audiences, refresh-token rotation, CSRF, rate limits, account deletion.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const { validate } = require('../tools/lib/schemas');
const rules = require('../tools/lib/rules');
const { makeSigner, generateSigningKey, verifyWithJwks } = require('../provider/lib/tokens');
const { guardedGet, isPublicAddress } = require('../provider/lib/net-guard');
const { clientIdProblem, cspSourceFor } = require('../provider/lib/client-info');
const { startProvider, testConfig, Browser, field, signUp, pkce, authorizePath, signInApp, api, clock, APP, ISSUER } = require('../provider/test-support');

const form = (o) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
async function tokenCall(base, o) {
  const res = await fetch(`${base}/token`, form(o));
  return { status: res.status, json: await res.json(), headers: res.headers };
}

// Runs authorize + consent and returns the code, without swapping it.
async function getCode(base, browser, { scope = 'openid profile openserial:library', allowPrivate = true, nonce } = {}) {
  const { verifier, challenge } = pkce();
  const page = await browser.get(authorizePath({ scope, challenge, state: 's1', nonce }));
  assert.equal(page.status, 200, page.text.slice(0, 300));
  const answer = await browser.post('/authorize/decision', { csrf: field(page.text, 'csrf'), request: field(page.text, 'request'), decision: 'allow', ...(allowPrivate ? { private: '1' } : {}) });
  const back = new URL(answer.location);
  return { code: back.searchParams.get('code'), verifier, back, page };
}
const swap = (base, code, verifier, extra = {}) => tokenCall(base, { grant_type: 'authorization_code', code, redirect_uri: APP.return_to[0], client_id: APP.client_id, code_verifier: verifier, ...extra });

test('discovery: the provider file is valid, on the issuer\'s own host, and OpenID configuration matches', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const info = await api(p.base, 'GET', '/.well-known/openserial.json');
  assert.equal(info.status, 200);
  assert.deepEqual(validate(info.json), []);
  assert.deepEqual(rules.checkProvider(info.json), []);
  for (const f of ['library', 'reviews', 'stats', 'desk', 'publish']) assert.equal(new URL(info.json[f]).origin, ISSUER);
  assert.equal(info.headers.get('access-control-allow-origin'), '*', 'web apps can read it');
  const oc = (await api(p.base, 'GET', '/.well-known/openid-configuration')).json;
  assert.equal(oc.issuer, ISSUER);
  assert.deepEqual(oc.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(oc.response_types_supported, ['code']);
  assert.deepEqual(oc.scopes_supported, ['openid', 'profile', 'openserial:library', 'openserial:library-private', 'openserial:reviews', 'openserial:desk', 'openserial:publish'], 'every scope of readers 6.3.1, and an author\'s');
  for (const k of ['authorization_endpoint', 'token_endpoint', 'userinfo_endpoint', 'jwks_uri', 'revocation_endpoint']) assert.equal(new URL(oc[k]).origin, ISSUER);
  const jwks = (await api(p.base, 'GET', '/jwks.json')).json;
  assert.equal(jwks.keys.length, 1);
  assert.equal(jwks.keys[0].alg, 'ES256');
  assert.equal(jwks.keys[0].d, undefined, 'never the private part');
});

test('the full sign-in: consent names the app and permissions; id_token checks out with the published keys', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const tokens = await signInApp(p.base, b, { scope: 'openid profile openserial:library openserial:library-private', nonce: 'nonce-42' });
  assert.match(tokens.consent.text, /Test Reader wants to use your/);
  assert.match(tokens.consent.text, /reader\.test/);
  assert.match(tokens.consent.text, /Keep your Library in sync/);
  assert.match(tokens.consent.text, /personal links to chapters you bought/);
  assert.match(tokens.consent.headers.get('content-security-policy'), /form-action 'self' https:\/\/reader\.test;/);
  assert.doesNotMatch(tokens.consent.text, /<script/i);
  assert.equal(tokens.token_type, 'Bearer');
  assert.equal(tokens.scope, 'openid profile openserial:library openserial:library-private');
  const jwks = (await api(p.base, 'GET', '/jwks.json')).json;
  const id = verifyWithJwks(tokens.id_token, jwks);
  assert.ok(id, 'id_token signature checks out');
  assert.equal(id.iss, ISSUER);
  assert.equal(id.aud, APP.client_id);
  assert.equal(id.nonce, 'nonce-42');
  assert.equal(id.name, 'Mira');
  assert.equal(id.email, undefined, 'email is never shared');
  const me = await api(p.base, 'GET', '/userinfo', { token: tokens.access_token });
  assert.deepEqual(me.json, { sub: id.sub, name: 'Mira' });
});

test('PKCE is required and must be S256; the verifier must match', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  for (const extra of [{ code_challenge_method: 'plain' }, { code_challenge: '' }, { code_challenge: 'short' }]) {
    const res = await b.get(authorizePath({ challenge: pkce().challenge, extra }));
    assert.equal(res.status, 303);
    const back = new URL(res.location);
    assert.equal(back.origin + back.pathname, APP.return_to[0]);
    assert.equal(back.searchParams.get('error'), 'invalid_request');
    assert.equal(back.searchParams.get('iss'), ISSUER);
  }
  const { code } = await getCode(p.base, b);
  const wrong = await swap(p.base, code, pkce().verifier);
  assert.equal(wrong.status, 400);
  assert.equal(wrong.json.error, 'invalid_grant');
  assert.equal(wrong.headers.get('cache-control'), 'no-store');
});

test('codes are single-use: a second use fails and cancels what the first use gave', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const { code, verifier } = await getCode(p.base, b);
  const first = await swap(p.base, code, verifier);
  assert.equal(first.status, 200);
  assert.equal((await api(p.base, 'GET', '/api/library', { token: first.json.access_token })).status, 200);
  const second = await swap(p.base, code, verifier);
  assert.equal(second.status, 400);
  assert.equal(second.json.error, 'invalid_grant');
  assert.equal((await api(p.base, 'GET', '/api/library', { token: first.json.access_token })).status, 401, 'tokens from a reused code stop working');
  assert.equal((await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: first.json.refresh_token, client_id: APP.client_id })).status, 400);
});

test('codes expire within 10 minutes, and must be swapped by the same app and return address', async (t) => {
  const now = clock();
  const p = await startProvider({ now });
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const late = await getCode(p.base, b);
  now.advance(5 * 60 * 1000 + 1000); // the default code life is 5 minutes
  assert.equal((await swap(p.base, late.code, late.verifier)).json.error, 'invalid_grant');
  const a = await getCode(p.base, b);
  assert.equal((await swap(p.base, a.code, a.verifier, { redirect_uri: APP.return_to[1] })).json.error, 'invalid_grant');
  const c = await getCode(p.base, b);
  assert.equal((await swap(p.base, c.code, c.verifier, { client_id: 'https://other.test/client.json' })).json.error, 'invalid_grant');
});

test('scopes this provider doesn\'t know are left out, not refused (readers 6.3.1)', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const tokens = await signInApp(p.base, b, { scope: 'openid openserial:reading-lists profile openserial:library https://future.example/scope openserial:reviews', allowPrivate: false });
  assert.equal(tokens.scope, 'openid profile openserial:library openserial:reviews', 'granted: the known ones, which the app reads back');
  assert.match(tokens.consent.text, /Post, edit and delete reviews in your name/);
  assert.doesNotMatch(tokens.consent.text, /reading-lists|future\.example/, 'nothing unknown is shown to the reader');
  const account = await b.get('/account');
  assert.match(account.text, /can post reviews/, 'the reader sees what each app may do');
});

test('return addresses: only ones the app lists; unknown apps and unlisted addresses never redirect', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const { challenge } = pkce();
  const evil = await b.get(authorizePath({ challenge, redirectUri: 'https://evil.test/steal' }));
  assert.equal(evil.status, 400);
  assert.equal(evil.location, null, 'no redirect to an unlisted address');
  assert.match(evil.text, /doesn&#39;t list/);
  const prefix = await b.get(authorizePath({ challenge, redirectUri: `${APP.return_to[0]}/../x` }));
  assert.equal(prefix.status, 400, 'exact match only');
  const unknown = await b.get(authorizePath({ challenge, client: { ...APP, client_id: 'https://nobody.test/client.json' } }));
  assert.equal(unknown.status, 400);
  assert.equal(unknown.location, null);
  // An app's own scheme works when listed, and the consent form may send the reader there.
  const native = await b.get(authorizePath({ challenge, redirectUri: 'testreader://signed-in' }));
  assert.equal(native.status, 200);
  assert.match(native.headers.get('content-security-policy'), /form-action 'self' testreader:;/);
  // A client info file that names a different client_id is refused.
  p.files.set('https://liar.test/client.json', { ...APP, client_id: 'https://reader.test/openserial-client.json' });
  const liar = await b.get(authorizePath({ challenge, client: { ...APP, client_id: 'https://liar.test/client.json' } }));
  assert.equal(liar.status, 400);
  assert.match(liar.text, /different client_id/);
});

test('client info is fetched safely: https only, never private network addresses', async () => {
  assert.equal(clientIdProblem('http://reader.test/c.json'), 'client_id must use https');
  assert.equal(clientIdProblem('http://localhost:8080/c.json', { allowLocalhost: true }), null);
  assert.equal(clientIdProblem('https://reader.test/c.json#x'), 'client_id must be a plain https address');
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a00:1', '100.64.0.1', '0.0.0.0', '64:ff9b::a00:1']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['93.184.216.34', '2606:4700:4700::1111', '8.8.8.8', '::ffff:8.8.8.8', '::ffff:808:808']) assert.equal(isPublicAddress(ip), true, ip);
  await assert.rejects(guardedGet('http://example.com/c.json'), /only https/);
  await assert.rejects(guardedGet('https://127.0.0.1/c.json'), /private network/);
  await assert.rejects(guardedGet('https://[::1]/c.json'), /private network/);
  await assert.rejects(guardedGet('https://localhost:1/c.json'), /private network/, 'checked on the address a name resolves to');
  assert.equal(cspSourceFor('https://reader.test/back?x=1'), 'https://reader.test');
  assert.equal(cspSourceFor('testreader://signed-in'), 'testreader:');
});

test('a server that sends a little now and then can’t keep us waiting, and "nothing new" is an answer', async (t) => {
  const server = http.createServer((req, res) => {
    if (req.url === '/same') { res.statusCode = 304; return res.end(); }
    if (req.url === '/away') { res.writeHead(302, { Location: '/same' }); return res.end(); }
    const drip = setInterval(() => res.write('x'), 20);
    return res.on('close', () => clearInterval(drip));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const at = `http://127.0.0.1:${server.address().port}`;
  await assert.rejects(guardedGet(`${at}/drip`, { allowLoopback: true, timeoutMs: 100 }), /no answer in time/);
  assert.equal((await guardedGet(`${at}/same`, { allowLoopback: true })).status, 304);
  await assert.rejects(guardedGet(`${at}/away`, { allowLoopback: true }), /redirects/);
});

test('testing on localhost: valid files on both sides in development mode, refused on a real deployment (core 1.3.1)', async (t) => {
  // A reader app under development, serving its client info from a real local server.
  const files = http.createServer((req, res) => {
    res.writeHead(req.url === '/openserial-client.json' ? 200 : 404, { 'content-type': 'application/json', connection: 'close' });
    res.end(JSON.stringify(devApp));
  });
  await new Promise((r) => files.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => files.close(r)));
  const origin = `http://127.0.0.1:${files.address().port}`;
  const devApp = { spec: '1.0', kind: 'client', client_id: `${origin}/openserial-client.json`, name: 'App In Progress', return_to: [`${origin}/signed-in`] };
  assert.deepEqual(validate(devApp), [], 'the schema accepts a localhost app now');

  const dev = await startProvider({ overrides: { issuer: 'http://localhost:7299', dev: { allow_localhost: true } }, fetchFile: guardedGet });
  t.after(() => dev.close());
  const info = (await api(dev.base, 'GET', '/.well-known/openserial.json')).json;
  assert.deepEqual(validate(info), [], 'a provider on localhost publishes a valid openserial.json');
  assert.deepEqual(rules.checkProvider(info), []);
  const b = new Browser(dev.base, { origin: 'http://localhost:7299' });
  await signUp(b);
  const tokens = await signInApp(dev.base, b, { client: devApp });
  assert.match(tokens.consent.text, /App In Progress wants to use your/);
  assert.equal(tokens.scope, 'openid profile openserial:library');

  // The same app against a provider on the internet: refused before anything is fetched.
  const real = await startProvider({ fetchFile: guardedGet });
  t.after(() => real.close());
  const page = await new Browser(real.base).get(authorizePath({ client: devApp, redirectUri: devApp.return_to[0], challenge: pkce().challenge }));
  assert.equal(page.status, 400);
  assert.equal(page.location, null, 'never sent anywhere');
  assert.match(page.text, /client_id must use https/);
});

test('audiences: only this provider\'s access tokens work here (readers 6.4)', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const tokens = await signInApp(p.base, b);
  const lib = (token) => api(p.base, 'GET', '/api/library', { token });
  assert.equal((await lib(tokens.access_token)).status, 200);
  // The id_token is for the app, not for this API.
  const idAsAccess = await lib(tokens.id_token);
  assert.equal(idAsAccess.status, 401);
  assert.match(idAsAccess.headers.get('www-authenticate'), /invalid_token/);
  // A well-signed token for another audience or issuer.
  const claims = JSON.parse(Buffer.from(tokens.access_token.split('.')[1], 'base64url').toString());
  const same = p.ctx.signer;
  assert.equal((await lib(same.sign({ ...claims, aud: 'https://author-host.test' }, 'at+jwt'))).status, 401);
  assert.equal((await lib(same.sign({ ...claims, iss: 'https://other-provider.test' }, 'at+jwt'))).status, 401);
  // Signed by somebody else's key, even with the right claims.
  const other = makeSigner([generateSigningKey('ES256')]);
  assert.equal((await lib(other.sign(claims, 'at+jwt'))).status, 401);
  // "alg: none" and expired tokens.
  const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).toString('base64url')}.${tokens.access_token.split('.')[1]}.`;
  assert.equal((await lib(none)).status, 401);
  assert.equal((await lib(same.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 3600 }, 'at+jwt'))).status, 401);
  // Tokens in the address are never accepted.
  assert.equal((await api(p.base, 'GET', `/api/library?access_token=${tokens.access_token}`)).status, 401);
  // Missing scope: 403 with the scope named.
  const narrow = await signInApp(p.base, b, { scope: 'openid profile' });
  const noLib = await lib(narrow.access_token);
  assert.equal(noLib.status, 403);
  assert.match(noLib.headers.get('www-authenticate'), /insufficient_scope/);
});

test('refresh tokens change on every use; an old one coming back ends that sign-in', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const first = await signInApp(p.base, b, { scope: 'openid profile openserial:library openserial:reviews' });
  const r1 = await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: APP.client_id });
  assert.equal(r1.status, 200);
  assert.notEqual(r1.json.refresh_token, first.refresh_token);
  assert.equal(r1.json.scope, first.scope);
  assert.equal((await api(p.base, 'GET', '/api/library', { token: r1.json.access_token })).status, 200);
  // Wrong app.
  assert.equal((await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: r1.json.refresh_token, client_id: 'https://other.test/c.json' })).json.error, 'invalid_grant');
  // That attempt used it up: the legitimate app's next refresh is a reuse, so everything ends.
  const reuse = await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: r1.json.refresh_token, client_id: APP.client_id });
  assert.equal(reuse.json.error, 'invalid_grant');
  assert.equal((await api(p.base, 'GET', '/api/library', { token: r1.json.access_token })).status, 401, 'the whole sign-in ended');

  // Narrowing scope on refresh is allowed; widening is not.
  const second = await signInApp(p.base, b, { scope: 'openid profile openserial:library' });
  const narrower = await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: second.refresh_token, client_id: APP.client_id, scope: 'openid' });
  assert.equal(narrower.json.scope, 'openid');
  const wider = await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: narrower.json.refresh_token, client_id: APP.client_id, scope: 'openid openserial:reviews' });
  assert.equal(wider.json.error, 'invalid_scope');
});

test('a just-used refresh token, sent again within seconds by the same app, gets the same answer (readers 6.7)', async (t) => {
  const now = clock();
  const p = await startProvider({ now });
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const refresh = (token, extra = {}) => tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: token, client_id: APP.client_id, ...extra });
  const works = async (access) => (await api(p.base, 'GET', '/api/library', { token: access })).status === 200;

  // A retry after a lost answer: the same tokens again, not new ones.
  const s = await signInApp(p.base, b);
  const first = await refresh(s.refresh_token);
  assert.equal(first.status, 200);
  now.advance(3000);
  const retry = await refresh(s.refresh_token);
  assert.equal(retry.status, 200);
  assert.deepEqual(retry.json, first.json, 'exactly the first answer: no second chain of tokens');
  assert.ok(await works(first.json.access_token), 'and the sign-in goes on');
  const next = await refresh(first.json.refresh_token);
  assert.equal(next.status, 200, 'the new refresh token works once, as usual');
  // ...but once that new token has been used, the old one is a third use: everything ends.
  assert.equal((await refresh(s.refresh_token)).json.error, 'invalid_grant');
  assert.equal(await works(next.json.access_token), false);

  // Two tabs refreshing at the same moment both get the same answer.
  const s2 = await signInApp(p.base, b);
  const [a, c] = await Promise.all([refresh(s2.refresh_token), refresh(s2.refresh_token)]);
  assert.deepEqual([a.status, c.status], [200, 200]);
  assert.deepEqual(a.json, c.json);
  assert.ok(await works(a.json.access_token));
  // The answer kept for replays is stored encrypted, and only for the grace period.
  const kept = [...p.ctx.store.items].filter(([k, v]) => v && k.startsWith('refresh-replay:'));
  assert.ok(kept.length >= 1);
  for (const [, v] of kept) {
    assert.doesNotMatch(JSON.stringify(v), new RegExp(a.json.refresh_token), 'no token readable at rest');
    assert.ok(v.exp - Date.now() <= p.cfg.tokens.refresh_grace_seconds * 1000);
  }

  // Too late: after the grace period, a reuse ends the sign-in, as before.
  const s3 = await signInApp(p.base, b);
  const r3 = await refresh(s3.refresh_token);
  now.advance((p.cfg.tokens.refresh_grace_seconds + 1) * 1000);
  assert.equal((await refresh(s3.refresh_token)).json.error, 'invalid_grant');
  assert.equal(await works(r3.json.access_token), false);

  // Another app, or a different request, within the grace period: not a retry, so it ends too.
  const s4 = await signInApp(p.base, b);
  const r4 = await refresh(s4.refresh_token);
  assert.equal((await refresh(s4.refresh_token, { client_id: 'https://other.test/c.json' })).json.error, 'invalid_grant');
  assert.equal(await works(r4.json.access_token), false);
  const s5 = await signInApp(p.base, b);
  const r5 = await refresh(s5.refresh_token);
  assert.equal((await refresh(s5.refresh_token, { scope: 'openid' })).json.error, 'invalid_grant');
  assert.equal(await works(r5.json.access_token), false);
});

test('with the grace period turned off, any reuse ends the sign-in at once', async (t) => {
  const p = await startProvider({ overrides: { tokens: { refresh_grace_seconds: 0 } } });
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const s = await signInApp(p.base, b);
  const first = await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: s.refresh_token, client_id: APP.client_id });
  assert.equal(first.status, 200);
  assert.equal((await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: s.refresh_token, client_id: APP.client_id })).json.error, 'invalid_grant');
  assert.equal((await api(p.base, 'GET', '/api/library', { token: first.json.access_token })).status, 401);
  assert.throws(() => testConfig({ tokens: { refresh_grace_seconds: 600 } }), /0 to 60/);
});

test('refresh tokens expire', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { tokens: { refresh_days: 1 } } });
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const s = await signInApp(p.base, b);
  now.advance(2 * 86400000);
  assert.equal((await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: s.refresh_token, client_id: APP.client_id })).json.error, 'invalid_grant');
  assert.equal((await api(p.base, 'GET', '/api/library', { token: s.access_token })).status, 401, 'the access token expired too');
});

test('consent: Cancel says access_denied; the personal-links permission needs the reader\'s tick and setting', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const { challenge } = pkce();
  const page = await b.get(authorizePath({ challenge, state: 'abc' }));
  const no = await b.post('/authorize/decision', { csrf: field(page.text, 'csrf'), request: field(page.text, 'request'), decision: 'deny' });
  const back = new URL(no.location);
  assert.equal(back.searchParams.get('error'), 'access_denied');
  assert.equal(back.searchParams.get('state'), 'abc');
  const again = await b.post('/authorize/decision', { csrf: field(page.text, 'csrf'), request: field(page.text, 'request'), decision: 'allow' });
  assert.equal(again.status, 400, 'each request is answered once');
  const unticked = await signInApp(p.base, b, { scope: 'openid openserial:library openserial:library-private', allowPrivate: false });
  assert.equal(unticked.scope, 'openid openserial:library');
  // Reader turns off syncing personal links: the app can't get the permission, and is told why.
  const account = await b.get('/account');
  await b.post('/account/settings', { csrf: field(account.text, 'csrf'), count: '1' });
  const off = await signInApp(p.base, b, { scope: 'openid openserial:library openserial:library-private', allowPrivate: true });
  assert.equal(off.scope, 'openid openserial:library');
  assert.match(off.consent.text, /turned that off/);
  // Unknown scopes are left out; openid is required.
  const odd = await signInApp(p.base, b, { scope: 'openid openserial:everything' });
  assert.equal(odd.scope, 'openid');
  const noOpenid = await b.get(authorizePath({ challenge, scope: 'openserial:library' }));
  assert.equal(new URL(noOpenid.location).searchParams.get('error'), 'invalid_scope');
});

test('signed-out readers sign in first, then see the consent page; prompt=none never shows a page', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const setup = new Browser(p.base);
  await signUp(setup, { email: 'kai@example.com' });
  const b = new Browser(p.base);
  const { challenge } = pkce();
  const none = await b.get(authorizePath({ challenge, extra: { prompt: 'none' } }));
  assert.equal(new URL(none.location).searchParams.get('error'), 'login_required');
  const page = await b.get(authorizePath({ challenge }));
  assert.match(page.text, /Sign in to continue to Test Reader/);
  const signedIn = await b.post('/signin', { csrf: field(page.text, 'csrf'), request: field(page.text, 'request'), email: 'Kai@Example.com ', password: 'correct horse battery' });
  assert.equal(signedIn.status, 303);
  assert.match(signedIn.location, /^\/authorize\/continue\?request=/);
  const consent = await b.get(signedIn.location);
  assert.match(consent.text, /Test Reader wants to use your/);
  const none2 = await b.get(authorizePath({ challenge, extra: { prompt: 'none' } }));
  assert.equal(new URL(none2.location).searchParams.get('error'), 'consent_required');
  await signInApp(p.base, b); // allow once
  const none3 = await b.get(authorizePath({ challenge, extra: { prompt: 'none' } }));
  assert.ok(new URL(none3.location).searchParams.get('code'), 'already allowed: a code straight away');
});

test('prompt=create: somebody new makes an account first, then goes on to the app (readers 6.1.3)', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const info = (await api(p.base, 'GET', '/.well-known/openid-configuration')).json;
  assert.ok(info.prompt_values_supported.includes('create'));
  const b = new Browser(p.base);
  const ask = () => b.get(authorizePath({ challenge: pkce().challenge, extra: { prompt: 'create' } }));
  const start = await ask();
  assert.equal(start.status, 303);
  assert.match(start.location, /^\/signup\?request=[^&]+$/);
  const page = await b.get(start.location);
  assert.match(page.text, /Create your account to continue to Test Reader/);
  const made = await b.post('/signup', { csrf: field(page.text, 'csrf'), request: field(page.text, 'request'), name: 'Noor', email: 'noor@example.com', password: 'correct horse battery' });
  assert.equal(made.status, 303);
  // The recovery code comes in between; "I've kept it" leads on to the app's question.
  const code = await b.get(made.location);
  const kept = await b.post('/account/recovery/kept', { csrf: field(code.text, 'csrf') });
  assert.match((await b.get(kept.location)).text, /Test Reader wants to use your/);
  assert.match((await ask()).text, /Test Reader wants to use your/, 'already signed in: no second account');
});

test('forms need our CSRF token and our own origin; wrong passwords are slowed down', async (t) => {
  const p = await startProvider({ overrides: { limits: { signin_per_email: [3, 900] } } });
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b, { email: 'lee@example.com' });
  const account = await b.get('/account');
  const csrf = field(account.text, 'csrf');
  assert.equal((await b.post('/account/profile', { csrf: 'forged', name: 'X' })).status, 403);
  assert.equal((await b.post('/account/profile', { csrf, name: 'X' }, { headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await b.post('/account/profile', { csrf, name: 'X' }, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  // Real browsers: our forms carry our Origin because pages send Referrer-Policy: same-origin
  // (under no-referrer they would send `Origin: null` and every form would fail).
  assert.equal(account.headers.get('referrer-policy'), 'same-origin');
  assert.equal((await b.post('/account/profile', { csrf, name: 'X' }, { headers: { origin: 'null', 'sec-fetch-site': '' } })).status, 403, 'a blank Origin with nothing else to go on');
  assert.equal((await b.post('/account/profile', { csrf, name: 'X' }, { headers: { origin: 'null', 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await b.post('/account/profile', { csrf: 'forged', name: 'X' }, { headers: { origin: 'null', 'sec-fetch-site': 'same-origin' } })).status, 403, 'still needs the token');
  assert.equal((await b.post('/account/profile', { csrf, name: 'X' }, { headers: { origin: 'null', 'sec-fetch-site': 'same-origin' } })).status, 200, 'blank Origin, but the browser says same-origin');
  assert.equal((await b.post('/account/profile', { csrf, name: 'Lee R.' })).status, 200);
  const other = new Browser(p.base);
  const page = await other.get('/signin');
  const token = field(page.text, 'csrf');
  assert.equal((await other.post('/signin', { email: 'lee@example.com', password: 'nope' })).status, 403, 'sign-in form needs the token too');
  for (let i = 0; i < 3; i++) assert.equal((await other.post('/signin', { csrf: token, email: 'lee@example.com', password: 'wrong password' })).status, 401);
  const blocked = await other.post('/signin', { csrf: token, email: 'lee@example.com', password: 'correct horse battery' });
  assert.equal(blocked.status, 429, 'even the right password waits once the limit is hit');
  // Unknown email and wrong password look the same.
  const other2 = new Browser(p.base);
  const page2 = await other2.get('/signin');
  const a = await other2.post('/signin', { csrf: field(page2.text, 'csrf'), email: 'nobody@example.com', password: 'whatever12345' });
  assert.equal(a.status, 401);
  assert.match(a.text, /don&#39;t match an account/);
  // Pages carry the strict headers.
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.ok(page.headers.getSetCookie().every((c) => /HttpOnly/.test(c) && /Secure/.test(c) && c.startsWith('__Host-')));
});

test('sign-up rules: password length, duplicate email, display name', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  const page = await b.get('/signup');
  const csrf = field(page.text, 'csrf');
  assert.equal((await b.post('/signup', { csrf, name: 'A', email: 'a@example.com', password: 'short' })).status, 400);
  assert.equal((await b.post('/signup', { csrf, name: 'A', email: 'not-an-email', password: 'long enough password' })).status, 400);
  assert.equal((await b.post('/signup', { csrf, name: '', email: 'a@example.com', password: 'long enough password' })).status, 400);
  assert.equal((await b.post('/signup', { csrf, name: 'A', email: 'a@example.com', password: 'password123' })).status, 400);
  assert.equal((await b.post('/signup', { csrf, name: 'A', email: 'a@example.com', password: 'long enough password' })).status, 303);
  const c = new Browser(p.base);
  const page2 = await c.get('/signup');
  assert.equal((await c.post('/signup', { csrf: field(page2.text, 'csrf'), name: 'B', email: 'A@EXAMPLE.COM', password: 'another long password' })).status, 409);
  const userId = await p.ctx.store.get(`email:${crypto.createHash('sha256').update('a@example.com').digest('base64url')}`);
  const stored = await p.ctx.store.get(`user:${userId}`);
  assert.match(stored.password, /^scrypt\$/);
  assert.doesNotMatch(JSON.stringify(stored), /long enough password/);
});

test('apps can be removed from the account page, and sign out ends the session', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const s = await signInApp(p.base, b);
  const account = await b.get('/account');
  assert.match(account.text, /Test Reader/);
  const grant = field(account.text, 'grant');
  await b.post('/account/apps/revoke', { csrf: field(account.text, 'csrf'), grant });
  assert.equal((await api(p.base, 'GET', '/api/library', { token: s.access_token })).status, 401);
  // The app can also sign itself out (RFC 7009).
  const s2 = await signInApp(p.base, b);
  assert.equal((await fetch(`${p.base}/revoke`, form({ token: s2.refresh_token, client_id: APP.client_id }))).status, 200);
  assert.equal((await api(p.base, 'GET', '/api/library', { token: s2.access_token })).status, 401);
  const account2 = await b.get('/account');
  await b.post('/signout', { csrf: field(account2.text, 'csrf') });
  assert.equal((await b.get('/account')).status, 303, 'signed out');
});

test('deleting the account: export offered first, then everything goes (readers 9.5)', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const s = await signInApp(p.base, b, { scope: 'openid profile openserial:library openserial:library-private openserial:reviews' });
  const lib = { spec: '1.0', kind: 'library', exported: '2026-12-01T10:00:00Z', follows: [{ novel: 'https://tale.test/novel.json', private: 'https://tale.test/r/abcdefghijklmnopqrstuv/novel.json', private_updated: '2026-12-01T10:00:00Z', updated: '2026-12-01T10:00:00Z', read_through: 3 }] };
  assert.equal((await api(p.base, 'PUT', '/api/library', { token: s.access_token, json: lib, headers: { 'if-match': '"empty"' } })).status, 204);
  const review = await api(p.base, 'POST', '/api/reviews', { token: s.access_token, json: { novel: 'https://tale.test/novel.json', rating: 4, text: 'Good.' } });
  assert.equal(review.status, 201);
  const page = await b.get('/account/delete');
  assert.match(page.text, /First, download your data/);
  const exported = await b.post('/account/export', { csrf: field(page.text, 'csrf') });
  assert.match(exported.headers.get('content-disposition'), /attachment; filename="library-/);
  const data = JSON.parse(exported.text);
  assert.deepEqual(validate(data), [], 'the export is a valid Library file');
  assert.equal(data.follows[0].private, lib.follows[0].private, 'with personal links');
  assert.deepEqual(Object.keys(data.extensions), [`${p.cfg.issuer}/about#export`], 'an extension documented on the provider\'s own about page');
  assert.equal(data.extensions[`${p.cfg.issuer}/about#export`].reviews.items.length, 1, 'and the reader\'s reviews');
  assert.deepEqual(validate(data.extensions[`${p.cfg.issuer}/about#export`].reviews), [], 'as a standard reviews file');
  assert.equal((await b.post('/account/delete', { csrf: field(page.text, 'csrf'), password: 'correct horse battery' })).status, 400, 'must confirm');
  assert.equal((await b.post('/account/delete', { csrf: field(page.text, 'csrf'), password: 'wrong one', confirm: '1' })).status, 401);
  const gone = await b.post('/account/delete', { csrf: field(page.text, 'csrf'), password: 'correct horse battery', confirm: '1' });
  assert.equal(gone.status, 200);
  assert.match(gone.text, /Your account is deleted/);
  assert.equal((await api(p.base, 'GET', '/api/library', { token: s.access_token })).status, 401);
  assert.equal((await fetch(review.json.id.replace(p.cfg.issuer, p.base))).status, 410, 'the review is gone');
  assert.equal((await tokenCall(p.base, { grant_type: 'refresh_token', refresh_token: s.refresh_token, client_id: APP.client_id })).status, 400);
  assert.equal((await b.get('/account')).status, 303);
  const keys = [...p.ctx.store.items].filter(([, v]) => v).map(([k]) => k);
  assert.deepEqual(keys.filter((k) => /^(user|lib|reading|seen|grant|session|email|user-grants|user-sessions):/.test(k)), [], 'nothing about the reader is left');
  // The same email can sign up again as a new account.
  const again = new Browser(p.base);
  await signUp(again);
});
