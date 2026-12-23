'use strict';
// Getting back into an account (recovery codes, email links, passwords) and reporting a story.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startProvider, Browser, field, signUp, signInApp, api, clock, authorizePath, pkce } = require('../provider/test-support');
const { makeMail } = require('../provider/lib/mail');

const PASSWORD = 'correct horse battery';
const EMAIL = 'mira@example.com';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest();
const codeOn = (page) => (/id="code">([^<]+)</.exec(page.text) || [])[1];
const userOf = async (p, email = EMAIL) => p.ctx.store.get(`user:${await p.ctx.store.get(`email:${sha256(email).toString('base64url')}`)}`);
async function start(t, options) {
  const p = await startProvider(options);
  t.after(() => p.close());
  return p;
}
async function forgot(browser, form, at = '/forgot') {
  const page = await browser.get('/forgot');
  return browser.post(at, { csrf: field(page.text, 'csrf'), email: EMAIL, ...form });
}
const signIn = async (p, password, email = EMAIL) => {
  const b = new Browser(p.base);
  const page = await b.get('/signin');
  return (await b.post('/signin', { csrf: field(page.text, 'csrf'), email, password })).status;
};

test('signing up shows a recovery code until it is kept, then goes on to the app', async (t) => {
  const p = await start(t);
  const b = new Browser(p.base);
  const wanted = await b.get(authorizePath({ challenge: pkce().challenge }));
  const request = field(wanted.text, 'request');
  const page = await b.get(`/signup?request=${request}`);
  assert.match(page.text, /Create your account to continue to Test Reader/);
  const made = await b.post('/signup', { csrf: field(page.text, 'csrf'), request, name: 'Mira', email: EMAIL, password: PASSWORD });
  assert.equal(made.location, '/account/recovery');
  const shown = await b.get(made.location);
  const code = codeOn(shown);
  assert.match(code, /^([A-HJ-NP-Z2-9]{4}-){4}[A-HJ-NP-Z2-9]{4}$/, 'no letters that look alike');
  assert.equal(codeOn(await b.get('/account/recovery')), code, 'still there after a reload');
  // One short script, for the Copy button, allowed by its fingerprint and nothing else.
  const script = /<script>(.*)<\/script>/.exec(shown.text)[1];
  assert.match(shown.headers.get('content-security-policy'), new RegExp(`script-src 'sha256-${sha256(script).toString('base64').replace(/[+/=]/g, '\\$&')}';`));
  assert.match(shown.text, /id="copy" hidden/, 'the button only shows where it works');
  // Stored: a fingerprint on the account, and the code itself only encrypted, until it's kept.
  const stored = JSON.stringify([...p.ctx.store.items]);
  assert.doesNotMatch(stored, new RegExp(code));
  assert.ok((await userOf(p)).recovery.hash);
  const other = new Browser(p.base);
  assert.equal((await other.get('/account/recovery')).status, 303, 'only in the browser that signed up');
  const kept = await b.post('/account/recovery/kept', { csrf: field(shown.text, 'csrf') });
  assert.equal(kept.location, `/authorize/continue?request=${request}`);
  assert.match((await b.get(kept.location)).text, /Test Reader wants to use your/);
  assert.equal((await b.get('/account/recovery')).location, '/account', 'never shown again');
});

test('forgot: email + recovery code + new password lets you back in, signs everything out and gives a new code', async (t) => {
  const p = await start(t);
  const old = new Browser(p.base);
  await signUp(old);
  const code = codeOn(await old.get('/account/recovery'));
  const app = await signInApp(p.base, old);
  const b = new Browser(p.base);
  const wrong = await forgot(b, { code: 'AAAA-AAAA-AAAA-AAAA-AAAA', password: 'a brand new password' });
  const nobody = await forgot(b, { email: 'nobody@example.com', code, password: 'a brand new password' });
  assert.equal(wrong.status, 401);
  assert.equal(nobody.status, 401);
  const plain = (r) => r.text.replace(/value="[^"]*"/g, '');
  assert.equal(plain(wrong), plain(nobody), 'nothing says whether there is an account');
  assert.equal((await forgot(b, { code, password: 'short' })).status, 400);
  const done = await forgot(b, { code: ` ${code.toLowerCase().replace(/-/g, ' ')} `, password: 'a brand new password' });
  assert.equal(done.status, 303, 'however it was typed');
  const next = codeOn(await b.get(done.location));
  assert.notEqual(next, code);
  assert.equal((await old.get('/account')).status, 303, 'the old browser is signed out');
  assert.equal((await api(p.base, 'GET', '/api/library', { token: app.access_token })).status, 401, 'and the apps');
  assert.equal(await signIn(p, PASSWORD), 401);
  assert.equal(await signIn(p, 'a brand new password'), 303);
  assert.equal((await forgot(new Browser(p.base), { code, password: 'yet another password' })).status, 401, 'the old code is used up');
  assert.equal((await forgot(new Browser(p.base), { code: next, password: 'yet another password' })).status, 303);
  const page = await new Browser(p.base).get('/forgot');
  assert.doesNotMatch(page.text, /Email me a link/, 'no email here, so it isn\'t offered');
  assert.match(page.text, /nobody can open the account/);
});

test('guessing is limited, for the email address and for the visitor', async (t) => {
  const p = await start(t, { overrides: { limits: { signin_per_email: [2, 900] } } });
  await signUp(new Browser(p.base));
  const b = new Browser(p.base);
  const guess = { code: 'AAAA-AAAA-AAAA-AAAA-AAAA', password: 'a brand new password' };
  assert.equal((await forgot(b, guess)).status, 401);
  assert.equal((await forgot(b, guess)).status, 401);
  assert.equal((await forgot(b, guess)).status, 429);
  assert.equal((await b.post('/forgot', { email: EMAIL, ...guess })).status, 403, 'and it must come from our own page');
});

test('an email link works once, for an hour, and asking never says whether there is an account', async (t) => {
  const now = clock();
  const sent = [];
  const p = await start(t, { now, mail: async (m) => { sent.push(m); }, overrides: { limits: { reset_per_email: [4, 3600] } } });
  const b = new Browser(p.base);
  await signUp(b);
  const ask = async (email = EMAIL) => { const r = await forgot(new Browser(p.base), { email }, '/forgot/email'); await new Promise((x) => setTimeout(x, 100)); return r; };
  const yes = await ask();
  const no = await ask('nobody@example.com');
  assert.equal(yes.status, 200);
  assert.equal(yes.text.replaceAll(EMAIL, '…'), no.text.replaceAll('nobody@example.com', '…'));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, EMAIL);
  const link = /https:\/\/accounts\.test(\/reset\?t=[\w-]{43})/.exec(sent[0].text)[1];
  assert.doesNotMatch(JSON.stringify([...p.ctx.store.items]), new RegExp(link.slice(9)), 'stored only as a fingerprint');
  const c = new Browser(p.base);
  await c.get(link); // a mail program looking at it first doesn't use it up
  const page = await c.get(link);
  const reset = { csrf: field(page.text, 'csrf'), t: field(page.text, 't') };
  assert.equal((await c.post('/reset', { ...reset, password: 'short' })).status, 400);
  const race = await Promise.all([1, 2].map((n) => c.post('/reset', { ...reset, password: `a brand new password ${n}` })));
  assert.deepEqual(race.map((r) => r.status).sort(), [303, 400], 'once');
  assert.ok(codeOn(await c.get('/account/recovery')), 'signed in, with a new recovery code');
  assert.equal((await b.get('/account')).status, 303, 'everyone else is signed out');
  assert.equal((await new Browser(p.base).get(link)).status, 400);
  // It ends after an hour, and when the password changes some other way.
  await ask();
  now.advance(3601000);
  assert.match((await new Browser(p.base).get(sent[1].text.match(/\/reset\S+/)[0])).text, /no longer works/);
  await ask();
  const user = await userOf(p);
  await p.ctx.store.put(`user:${user.id}`, { ...user, password: `${user.password}x` });
  assert.equal((await new Browser(p.base).get(sent[2].text.match(/\/reset\S+/)[0])).status, 400);
  // Nobody's inbox can be flooded; the answer stays the same.
  await ask();
  assert.equal((await ask()).status, 200);
  assert.equal(sent.length, 4);
});

test('email goes out through Resend, and only when it is set up', async () => {
  assert.equal(makeMail({ email: null }), null);
  const calls = [];
  const send = makeMail({ email: { resend_key: 're_1', from: 'Accounts <hi@example.org>' } }, { fetch: async (url, init) => { calls.push([url, init]); return new Response('{}', { status: calls.length > 1 ? 422 : 200 }); } });
  await send({ to: 'a@example.com', subject: 'S', text: 'T' });
  assert.equal(calls[0][0], 'https://api.resend.com/emails');
  assert.equal(calls[0][1].headers.Authorization, 'Bearer re_1');
  assert.deepEqual(JSON.parse(calls[0][1].body), { from: 'Accounts <hi@example.org>', to: ['a@example.com'], subject: 'S', text: 'T' });
  await assert.rejects(send({ to: 'a@example.com', subject: 'S', text: 'T' }), /422/);
});

test('signed in: change the password, make a new recovery code; both ask for the password', async (t) => {
  const p = await start(t);
  const b = new Browser(p.base);
  await signUp(b);
  const first = codeOn(await b.get('/account/recovery'));
  const elsewhere = new Browser(p.base);
  const page2 = await elsewhere.get('/signin');
  await elsewhere.post('/signin', { csrf: field(page2.text, 'csrf'), email: EMAIL, password: PASSWORD });
  const app = await signInApp(p.base, b);
  const csrf = field((await b.get('/account')).text, 'csrf');
  assert.equal((await b.post('/account/password', { csrf, password: 'wrong', new_password: 'a brand new password' })).status, 401);
  assert.equal((await b.post('/account/password', { csrf, password: PASSWORD, new_password: 'short' })).status, 400);
  assert.equal((await b.post('/account/password', { password: PASSWORD, new_password: 'a brand new password' })).status, 403);
  const changed = await b.post('/account/password', { csrf, password: PASSWORD, new_password: 'a brand new password' });
  assert.match(changed.text, /Password changed/);
  assert.equal((await b.get('/account')).status, 200, 'this browser stays');
  assert.equal((await elsewhere.get('/account')).status, 303, 'the others are signed out');
  assert.equal((await api(p.base, 'GET', '/api/library', { token: app.access_token })).status, 200, 'apps stay: they are listed, and can be removed');
  assert.equal((await b.post('/account/recovery', { csrf, password: PASSWORD })).status, 401);
  const made = await b.post('/account/recovery', { csrf, password: 'a brand new password' });
  const second = codeOn(await b.get(made.location));
  assert.ok(second && second !== first);
  assert.equal((await forgot(new Browser(p.base), { code: first, password: 'yet another password' })).status, 401);
  assert.equal((await forgot(new Browser(p.base), { code: second, password: 'yet another password' })).status, 303);
});

test('an account from before recovery codes is told it can get one', async (t) => {
  const p = await start(t);
  const b = new Browser(p.base);
  await signUp(b);
  const { recovery, ...user } = await userOf(p);
  assert.ok(recovery);
  await p.ctx.store.put(`user:${user.id}`, user);
  assert.match((await b.get('/account')).text, /Get a recovery code/);
  assert.equal((await forgot(new Browser(p.base), { code: '', password: 'a brand new password' })).status, 401);
});

test('every page says little, has no outside parts, and points to help', async (t) => {
  const p = await start(t);
  const b = new Browser(p.base);
  for (const at of ['/', '/about', '/signin', '/signup', '/forgot', '/report']) {
    const page = await b.get(at);
    assert.equal(page.status, 200, at);
    assert.doesNotMatch(page.text, /<script/, `${at} works without scripts`);
    assert.match(page.text, /href="\/report"/, `${at} says where to report a story`);
    assert.doesNotMatch(page.text, /(?:src|href)="https?:/, `${at} loads nothing from elsewhere`);
  }
});

// ---------- reporting a story ----------

const REPORT = { url: 'https://accounts.test/@rhea/salt/', kind: 'copied', work: 'Salt Lantern, https://ana.example/', about: 'Chapters 1 to 9 are mine.', name: 'Ana Writer', email: 'ana@example.com', good_faith: '1', accurate: '1' };

test('anyone can report a story; a copyright notice has everything it needs', async (t) => {
  const p = await start(t, { overrides: { admin: { token_sha256: sha256('mod-token').toString('hex') } } });
  const b = new Browser(p.base);
  const page = await b.get(`/report?url=${encodeURIComponent('https://accounts.test/@rhea/"><b>')}`);
  assert.match(page.text, /value="https:\/\/accounts\.test\/@rhea\/&quot;&gt;&lt;b&gt;"/);
  const csrf = field(page.text, 'csrf');
  const post = (over) => b.post('/report', { csrf, ...REPORT, ...over });
  for (const [what, over] of Object.entries({
    'another site': { url: 'https://elsewhere.example/@rhea/' }, 'not a story': { url: 'https://accounts.test/account' }, 'no address': { url: '' }, 'no kind': { kind: 'x' }, 'nothing said': { about: ' ' },
    'no original': { work: '' }, 'no name': { name: '' }, 'no email': { email: 'ana' }, 'one statement missing': { good_faith: '' }, 'the other missing': { accurate: '' },
  })) {
    const res = await post(over);
    assert.equal(res.status, 400, what);
    if (what === 'no name') assert.match(res.text, /Chapters 1 to 9 are mine\./, 'what was typed is still there');
  }
  assert.equal((await b.post('/report', REPORT)).status, 403);
  const done = await post({ about: 'Chapters 1 to 9\u0000 are mine.' });
  const id = /<strong>(R-[A-Z0-9]{8})<\/strong>/.exec(done.text)[1];
  assert.equal((await post({ kind: 'illegal', work: '', good_faith: '', accurate: '' })).status, 200, 'the statements are for copyright only');

  const admin = (method, at, json, token = 'mod-token') => api(p.base, method, at, { token, json });
  assert.equal((await admin('GET', '/admin/complaints', undefined, 'wrong')).status, 401);
  const { complaints } = (await admin('GET', '/admin/complaints')).json;
  assert.equal(complaints.length, 2);
  const mine = complaints.find((c) => c.id === id);
  assert.deepEqual([mine.site, mine.state, mine.about, mine.good_faith, mine.accurate], ['rhea', 'open', 'Chapters 1 to 9 are mine.', true, true]);
  assert.equal(complaints.find((c) => c.id !== id).good_faith, undefined);
  assert.equal((await admin('POST', `/admin/complaints/${id}`, { state: 'done' })).status, 422);
  assert.equal((await admin('POST', '/admin/complaints/R-AAAAAAAA', { state: 'open' })).status, 404);
  const upheld = await admin('POST', `/admin/complaints/${id}`, { state: 'upheld', note: 'Same text, older dates.' });
  assert.deepEqual([upheld.json.state, upheld.json.note], ['upheld', 'Same text, older dates.']);
});

test('reports are limited per visitor, and reach the owner by email if there is one', async (t) => {
  const sent = [];
  const p = await start(t, { mail: async (m) => { sent.push(m); }, overrides: { contact: 'owner@example.org', limits: { reports_per_ip: [1, 3600] } } });
  const b = new Browser(p.base);
  const csrf = field((await b.get('/report')).text, 'csrf');
  assert.equal((await b.post('/report', { csrf, ...REPORT })).status, 200);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual([sent[0].to, sent[0].replyTo], ['owner@example.org', 'ana@example.com']);
  assert.match(sent[0].text, /Chapters 1 to 9 are mine\./);
  assert.equal((await b.post('/report', { csrf, ...REPORT })).status, 429);
  assert.match((await b.get('/about')).text, /mailto:owner@example\.org/);
});
