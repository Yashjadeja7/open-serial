'use strict';
// Accounts: email + password (scrypt), sessions in cookies, CSRF protection, and the account pages
// (profile, privacy settings, apps with access, export, delete). Readers 9.1, 9.3a, 9.5. Getting back
// in after a forgotten password is in recovery.js.
const { HttpError, readForm, parseCookies, addCookie, sendHtml, send, redirect, clientIp } = require('./http');
const { randomToken, randomId, sha256url, hmac, safeEqual, hashPassword, verifyPassword } = require('./secure');
const { writeZip } = require('./zip');
const pages = require('./pages');

const COMMON_PASSWORDS = new Set(['password123', '1234567890', 'qwertyuiop', 'password1234', '12345678910', 'iloveyou123', 'letmein1234', 'abcdefghij', 'passwordpassword', '0123456789']);

const cookieName = (ctx, base) => (ctx.cfg.secure ? `__Host-${base}` : base);
const emailKey = (email) => `email:${sha256url(email)}`;
const normEmail = (e) => String(e || '').trim().toLowerCase().normalize('NFC');

async function limit(ctx, name, key, rule) {
  const [max, seconds] = rule;
  const n = await ctx.store.incr(`rl:${name}:${sha256url(String(key))}`, seconds);
  if (n > max) throw new HttpError(429, 'rate_limited', 'Too many attempts. Please wait a little and try again.', { retryAfter: seconds });
}

// ---------- users ----------

function emailProblem(email) {
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Please enter a valid email address.';
  return null;
}
function passwordProblem(ctx, password, email) {
  if (password.length < ctx.cfg.passwords.min_length) return `Your password needs at least ${ctx.cfg.passwords.min_length} characters.`;
  if (password.length > 200) return 'Your password is too long (200 characters at most).';
  if (password.toLowerCase() === email || COMMON_PASSWORDS.has(password.toLowerCase())) return 'That password is too easy to guess. Please choose another.';
  return null;
}
function nameProblem(name) {
  if (!name || name.length > 100) return 'Please enter a display name (100 characters at most).';
  if (/[\u0000-\u001f\u007f]/.test(name)) return 'Your display name has characters that can\'t be shown.';
  return null;
}
function pictureProblem(picture) {
  if (!picture) return null;
  try {
    const u = new URL(picture);
    if (u.protocol !== 'https:' || picture.length > 500 || /[\s"'<>\\]/.test(picture)) throw new Error();
  } catch {
    return 'The picture must be a link starting with https.';
  }
  return null;
}

async function createUser(ctx, { email, password, name, count }) {
  const id = randomId('u-', 16);
  if (!(await ctx.store.add(emailKey(email), id))) return null; // email already used
  const user = {
    id, email, name, created: new Date(ctx.now()).toISOString(),
    password: await hashPassword(password, ctx.cfg.passwords.scrypt_n),
    settings: { sync_private: true, count_in_stats: Boolean(count) },
  };
  await ctx.store.put(`user:${id}`, user);
  return user;
}

const idFor = (ctx, email) => ctx.store.get(emailKey(email));
const getUser = (ctx, id) => (id ? ctx.store.get(`user:${id}`) : null);
const saveUser = (ctx, user) => ctx.store.put(`user:${user.id}`, user);

// Checks a password in about the same time whether or not the account exists (no account guessing).
let dummyHash;
async function checkPassword(ctx, email, password) {
  const id = await idFor(ctx, email);
  const user = id ? await getUser(ctx, id) : null;
  if (!user) {
    dummyHash ||= await hashPassword('not a real password', ctx.cfg.passwords.scrypt_n);
    await verifyPassword(password, dummyHash);
    return null;
  }
  return (await verifyPassword(password, user.password)) ? user : null;
}

// ---------- sessions and CSRF ----------

async function startSession(ctx, res, user) {
  const token = randomToken(32);
  const key = sha256url(token);
  const seconds = ctx.cfg.sessions.days * 86400;
  await ctx.store.put(`session:${key}`, { user: user.id, csrf: randomToken(24), created: ctx.now(), expires: ctx.now() + seconds * 1000 }, { ttl: seconds });
  await ctx.store.setAdd(`user-sessions:${user.id}`, key);
  addCookie(res, cookieName(ctx, 'osp_session'), token, { maxAge: seconds, secure: ctx.cfg.secure });
  return key;
}

async function currentSession(ctx, req) {
  const token = parseCookies(req)[cookieName(ctx, 'osp_session')];
  if (!token || token.length > 100) return null;
  const key = sha256url(token);
  const session = await ctx.store.get(`session:${key}`);
  if (!session || session.expires <= ctx.now()) return null;
  const user = await getUser(ctx, session.user);
  return user ? { key, session, user } : null;
}

async function endSession(ctx, res, current) {
  if (current) {
    await ctx.store.del(`session:${current.key}`);
    await ctx.store.setRemove(`user-sessions:${current.user.id}`, current.key);
  }
  addCookie(res, cookieName(ctx, 'osp_session'), '', { maxAge: 0, secure: ctx.cfg.secure });
}

// Signs this account out in every browser, but for the one with the session `except`.
async function endSessions(ctx, user, except = null) {
  const keys = (await ctx.store.setMembers(`user-sessions:${user.id}`)).filter((k) => k !== except);
  for (const k of keys) await ctx.store.del(`session:${k}`);
  await ctx.store.setRemove(`user-sessions:${user.id}`, ...keys);
}

// Before sign-in there's no session, so forms carry a token tied to a random cookie instead.
function anonymousCsrf(ctx, req, res) {
  const name = cookieName(ctx, 'osp_csrf');
  let value = parseCookies(req)[name];
  if (!value || !/^[A-Za-z0-9_-]{20,100}$/.test(value)) {
    value = randomToken(24);
    addCookie(res, name, value, { secure: ctx.cfg.secure, sameSite: 'Strict' });
  }
  return hmac(ctx.secrets.cookie, `csrf:${value}`);
}

// Form posts must come from our own pages: same-site browser signals, and the form's token.
function checkCsrf(ctx, req, form, current) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'csrf', 'This form must be sent from this site.');
  const origin = req.headers.origin;
  // `Origin: null` is accepted only when the browser itself says the post came from this site
  // (a privacy setting or extension can blank the Origin); the form token below is still required.
  if (origin === 'null' ? site !== 'same-origin' : origin && origin !== ctx.cfg.issuer) throw new HttpError(403, 'csrf', 'This form must be sent from this site.');
  let expected;
  if (current) expected = current.session.csrf;
  else {
    const value = parseCookies(req)[cookieName(ctx, 'osp_csrf')];
    expected = value ? hmac(ctx.secrets.cookie, `csrf:${value}`) : null;
  }
  if (!expected || !safeEqual(String(form.csrf || ''), expected)) throw new HttpError(403, 'csrf', 'This page has expired. Please go back, reload it and try again.');
}

// ---------- page handlers ----------

const continueTo = (request) => (request && /^[a-z0-9]{10,40}$/.test(request) ? `/authorize/continue?request=${request}` : '/account');

async function pendingAppName(ctx, request) {
  if (!request || !/^[a-z0-9]{10,40}$/.test(request)) return null;
  const pending = await ctx.store.get(`authreq:${request}`);
  return pending ? pending.client_name : null;
}

async function signinPage(ctx, req, res, { error, email, status = 200, request } = {}) {
  const url = new URL(req.url, ctx.cfg.issuer);
  request ||= url.searchParams.get('request') || '';
  const current = await currentSession(ctx, req);
  if (current && !error) return redirect(res, continueTo(request));
  sendHtml(res, status, pages.signin(ctx.cfg, { csrf: anonymousCsrf(ctx, req, res), email, error, request, appName: await pendingAppName(ctx, request) }));
}

async function signinPost(ctx, req, res) {
  const form = await readForm(req);
  checkCsrf(ctx, req, form, null);
  const email = normEmail(form.email);
  const request = form.request || '';
  try {
    await limit(ctx, 'signin-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.signin_per_ip);
    await limit(ctx, 'signin-email', email, ctx.cfg.limits.signin_per_email);
  } catch (err) {
    return signinPage(ctx, req, res, { error: err.message, email, status: 429, request });
  }
  const user = await checkPassword(ctx, email, String(form.password || ''));
  if (!user) return signinPage(ctx, req, res, { error: 'That email and password don\'t match an account.', email, status: 401, request });
  await startSession(ctx, res, user);
  redirect(res, continueTo(request));
}

async function signupPage(ctx, req, res, { error, email, name, status = 200, request } = {}) {
  const url = new URL(req.url, ctx.cfg.issuer);
  request ||= url.searchParams.get('request') || '';
  sendHtml(res, status, pages.signup(ctx.cfg, { csrf: anonymousCsrf(ctx, req, res), email, name, error, request, appName: await pendingAppName(ctx, request) }));
}

async function signupPost(ctx, req, res) {
  const form = await readForm(req);
  checkCsrf(ctx, req, form, null);
  const email = normEmail(form.email);
  const name = String(form.name || '').trim().normalize('NFC');
  const password = String(form.password || '');
  const request = form.request || '';
  const again = (error, status = 400) => signupPage(ctx, req, res, { error, email, name, status, request });
  const problem = nameProblem(name) || emailProblem(email) || passwordProblem(ctx, password, email);
  if (problem) return again(problem);
  try {
    await limit(ctx, 'signup-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.signup_per_ip);
  } catch (err) {
    return again(err.message, 429);
  }
  const user = await createUser(ctx, { email, password, name, count: form.count === '1' });
  if (!user) return again('There is already an account with that email. Try signing in.', 409);
  const session = await startSession(ctx, res, user);
  await ctx.recovery.newCode(ctx, user, session, continueTo(request));
  redirect(res, '/account/recovery'); // shows the recovery code, then goes on to the app
}

async function signoutPost(ctx, req, res) {
  const form = await readForm(req);
  const current = await currentSession(ctx, req);
  if (current) checkCsrf(ctx, req, form, current);
  await endSession(ctx, res, current);
  redirect(res, '/');
}

async function requireSession(ctx, req, res) {
  const current = await currentSession(ctx, req);
  if (!current) { redirect(res, '/signin', 303); return null; }
  return current;
}

async function userApps(ctx, userId) {
  const ids = await ctx.store.setMembers(`user-grants:${userId}`);
  const grants = (await ctx.store.getMany(ids.map((g) => `grant:${g}`))).filter(Boolean);
  return grants.sort((a, b) => (a.created < b.created ? 1 : -1));
}

async function accountPage(ctx, req, res, { message, error, status = 200, current } = {}) {
  current ||= await requireSession(ctx, req, res);
  if (!current) return;
  const user = current.user;
  const [apps, used, address] = await Promise.all([userApps(ctx, user.id), ctx.store.blobSpace(user.id), ctx.publish.addressFor(user)]);
  sendHtml(res, status, pages.account(ctx.cfg, { user, csrf: current.session.csrf, apps, used, address, message, error }));
}

async function profilePost(ctx, req, res) {
  const current = await requireSession(ctx, req, res);
  if (!current) return;
  const form = await readForm(req);
  checkCsrf(ctx, req, form, current);
  const name = String(form.name || '').trim().normalize('NFC');
  const picture = String(form.picture || '').trim();
  const problem = nameProblem(name) || pictureProblem(picture);
  if (problem) return accountPage(ctx, req, res, { error: problem, status: 400, current });
  current.user.name = name;
  if (picture) current.user.picture = picture; else delete current.user.picture;
  await saveUser(ctx, current.user);
  accountPage(ctx, req, res, { message: 'Profile saved. Apps and reviews show the new name.', current });
}

async function settingsPost(ctx, req, res) {
  const current = await requireSession(ctx, req, res);
  if (!current) return;
  const form = await readForm(req);
  checkCsrf(ctx, req, form, current);
  const user = current.user;
  const syncPrivate = form.sync_private === '1';
  const count = form.count === '1';
  if (user.settings.sync_private && !syncPrivate) await ctx.library.forgetPrivate(user);
  if (user.settings.count_in_stats && !count) await ctx.stats.forget(user.id);
  user.settings = { ...user.settings, sync_private: syncPrivate, count_in_stats: count };
  await saveUser(ctx, user);
  accountPage(ctx, req, res, { message: 'Privacy settings saved.', current });
}

async function revokePost(ctx, req, res) {
  const current = await requireSession(ctx, req, res);
  if (!current) return;
  const form = await readForm(req);
  checkCsrf(ctx, req, form, current);
  const grant = await ctx.store.get(`grant:${form.grant}`);
  if (grant && grant.user === current.user.id) await ctx.oidc.revokeGrant(grant);
  accountPage(ctx, req, res, { message: 'That app no longer has access.', current });
}

// Everything synced for reading: the Library (with personal links: readers 5.2) and their reviews.
async function exportData(ctx, user) {
  return { library: await ctx.library.exportFor(user), reviews: await ctx.reviews.exportFor(user) };
}

async function exportPost(ctx, req, res) {
  const current = await requireSession(ctx, req, res);
  if (!current) return;
  const form = await readForm(req);
  checkCsrf(ctx, req, form, current);
  const data = await exportData(ctx, current.user);
  const day = new Date(ctx.now()).toISOString().slice(0, 10);
  // Reviews travel in an extension (spec V5), keyed by the page that documents it.
  const extension = `${ctx.cfg.issuer}/about#export`;
  send(res, 200, JSON.stringify({ ...data.library, extensions: { ...(data.library.extensions || {}), [extension]: { reviews: data.reviews } } }, null, 2), {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="library-${day}.json"`,
    'Cache-Control': 'no-store',
  });
}

// Everything kept for writing, as a ZIP: each desk, what's online, what comes out later, and the numbers.
async function exportWritingPost(ctx, req, res) {
  const current = await requireSession(ctx, req, res);
  if (!current) return;
  checkCsrf(ctx, req, await readForm(req), current);
  const user = current.user;
  const wanted = [];
  for (const { name, entries } of await ctx.desk.named(user)) for (const [path, file] of entries) wanted.push([`${name}/${path}`, file]);
  for (const { from, entries } of await ctx.publish.versionsOf(user)) {
    const folder = from ? `online-from-${from.replace(/[^0-9A-Za-z]+/g, '-')}` : 'online';
    for (const [path, file] of entries) wanted.push([`${folder}/${path}`, file]);
  }
  if (!wanted.length) return accountPage(ctx, req, res, { message: 'There\'s nothing on your writing desk yet.', current });
  async function* files() { // a few at a time, in order
    const ahead = [];
    const next = async () => { const [path, bytes] = await ahead.shift(); return [path, await bytes]; };
    for (const [path, file] of wanted) {
      const bytes = ctx.files.read(user.id, file);
      bytes.catch(() => {}); // a failure is met when its turn comes
      ahead.push([path, bytes]);
      if (ahead.length === 8) { const f = await next(); if (f[1]) yield f; }
    }
    while (ahead.length) { const f = await next(); if (f[1]) yield f; }
    yield* ctx.analytics.everything(user);
  }
  const headers = { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="writing-${new Date(ctx.now()).toISOString().slice(0, 10)}.zip"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  await writeZip(res, files(), new Date(ctx.now()));
}

async function deletePage(ctx, req, res, { error, status = 200 } = {}) {
  const current = await requireSession(ctx, req, res);
  if (!current) return;
  sendHtml(res, status, pages.deletePage(ctx.cfg, { user: current.user, csrf: current.session.csrf, error, address: await ctx.publish.addressFor(current.user) }));
}

async function deleteAccount(ctx, user) {
  for (const grant of await userApps(ctx, user.id)) await ctx.oidc.revokeGrant(grant);
  await ctx.reviews.forgetUser(user);
  await ctx.stats.forget(user.id);
  await ctx.library.forgetUser(user);
  await ctx.publish.forgetUser(user);
  await ctx.desk.forgetUser(user);
  await ctx.files.forgetUser(user);
  await endSessions(ctx, user);
  await ctx.store.del(`user-sessions:${user.id}`);
  await ctx.store.del(`user-grants:${user.id}`);
  await ctx.store.del(emailKey(user.email));
  await ctx.store.del(`user:${user.id}`);
}

async function deletePost(ctx, req, res) {
  const current = await requireSession(ctx, req, res);
  if (!current) return;
  const form = await readForm(req);
  checkCsrf(ctx, req, form, current);
  if (form.confirm !== '1') return deletePage(ctx, req, res, { error: 'Please tick the box to confirm.', status: 400 });
  await limit(ctx, 'delete', current.user.id, ctx.cfg.limits.signin_per_email);
  if (!(await verifyPassword(String(form.password || ''), current.user.password))) return deletePage(ctx, req, res, { error: 'That password isn\'t right.', status: 401 });
  await deleteAccount(ctx, current.user);
  addCookie(res, cookieName(ctx, 'osp_session'), '', { maxAge: 0, secure: ctx.cfg.secure });
  sendHtml(res, 200, pages.message(ctx.cfg, 'Your account is deleted', 'Your account, Library, reviews, writing desk and everything you put online are gone.'));
}

module.exports = {
  limit, createUser, idFor, getUser, saveUser, checkPassword, startSession, currentSession, requireSession, endSessions, anonymousCsrf, checkCsrf,
  accountPage, userApps, continueTo, deleteAccount, exportData, normEmail, emailProblem, passwordProblem,
  routes: {
    'GET /signin': signinPage, 'POST /signin': signinPost, 'GET /signup': signupPage, 'POST /signup': signupPost,
    'POST /signout': signoutPost, 'GET /account': (ctx, req, res) => accountPage(ctx, req, res), 'POST /account/profile': profilePost,
    'POST /account/settings': settingsPost, 'POST /account/apps/revoke': revokePost, 'POST /account/export': exportPost,
    'POST /account/export/writing': exportWritingPost,
    'GET /account/delete': (ctx, req, res) => deletePage(ctx, req, res), 'POST /account/delete': deletePost,
  },
};
