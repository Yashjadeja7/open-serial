'use strict';
// Getting back in, and changing a password.
//
// Everyone gets a recovery code when they sign up. We keep only its fingerprint; the code itself is
// kept encrypted for up to an hour, so the page showing it survives a reload or a trip to a password
// manager, and is dropped as soon as the person says they've kept it. With the code (or, if this
// provider can send email, with a link that works once within an hour) they can set a new password.
// That signs out every browser and app, and gives them a new code.
const { readForm, sendHtml, redirect, clientIp } = require('./http');
const { randomToken, sha256url, safeEqual, hashPassword, verifyPassword, recoveryCode, recoveryHash } = require('./secure');
const accounts = require('./accounts');
const pages = require('./pages');

const LINK_SECONDS = 3600;

// ---------- the code ----------

// Gives this account a new code and leaves it for the next page to show. Saves the user.
async function newCode(ctx, user, sessionKey, next = '/account') {
  const code = recoveryCode();
  user.recovery = { hash: recoveryHash(user.id, code), made: new Date(ctx.now()).toISOString() };
  await accounts.saveUser(ctx, user);
  await ctx.store.put(`recovery-shown:${sessionKey}`, { next, sealed: ctx.box.seal(code, `recovery:${user.id}`) }, { ttl: 3600 });
}

async function codePage(ctx, req, res) {
  const current = await accounts.requireSession(ctx, req, res);
  if (!current) return;
  const waiting = await ctx.store.get(`recovery-shown:${current.key}`);
  if (!waiting) return redirect(res, '/account');
  sendHtml(res, 200, pages.recoveryCode(ctx.cfg, { user: current.user, csrf: current.session.csrf, code: ctx.box.open(waiting.sealed, `recovery:${current.user.id}`) }), { script: pages.COPY_SCRIPT_HASH });
}

async function keptPost(ctx, req, res) {
  const current = await accounts.requireSession(ctx, req, res);
  if (!current) return;
  accounts.checkCsrf(ctx, req, await readForm(req), current);
  const waiting = await ctx.store.take(`recovery-shown:${current.key}`);
  redirect(res, waiting ? waiting.next : '/account');
}

// ---------- signed in: a new code, a new password ----------

async function askPassword(ctx, current, password) {
  await accounts.limit(ctx, 'password-check', current.user.id, ctx.cfg.limits.signin_per_email);
  return verifyPassword(String(password || ''), current.user.password);
}

async function newCodePost(ctx, req, res) {
  const current = await accounts.requireSession(ctx, req, res);
  if (!current) return;
  const form = await readForm(req);
  accounts.checkCsrf(ctx, req, form, current);
  if (!(await askPassword(ctx, current, form.password))) return accounts.accountPage(ctx, req, res, { error: 'That password isn\'t right.', status: 401, current });
  await newCode(ctx, current.user, current.key);
  redirect(res, '/account/recovery');
}

async function passwordPost(ctx, req, res) {
  const current = await accounts.requireSession(ctx, req, res);
  if (!current) return;
  const form = await readForm(req);
  accounts.checkCsrf(ctx, req, form, current);
  const password = String(form.new_password || '');
  const again = (error, status) => accounts.accountPage(ctx, req, res, { error, status, current });
  if (!(await askPassword(ctx, current, form.password))) return again('That password isn\'t right.', 401);
  const problem = accounts.passwordProblem(ctx, password, current.user.email);
  if (problem) return again(problem, 400);
  current.user.password = await hashPassword(password, ctx.cfg.passwords.scrypt_n);
  await accounts.saveUser(ctx, current.user);
  await accounts.endSessions(ctx, current.user, current.key);
  accounts.accountPage(ctx, req, res, { message: 'Password changed. Every other browser is signed out.', current });
}

// ---------- signed out: forgot ----------

function forgotPage(ctx, req, res, { error, email, status = 200, request } = {}) {
  request ||= new URL(req.url, ctx.cfg.issuer).searchParams.get('request') || '';
  sendHtml(res, status, pages.forgot(ctx.cfg, { csrf: accounts.anonymousCsrf(ctx, req, res), error, email, request, canEmail: Boolean(ctx.mail) }));
}

// A new password, everything else signed out, a new code, and this browser signed in.
async function startAgain(ctx, res, user, password, next) {
  user.password = await hashPassword(password, ctx.cfg.passwords.scrypt_n);
  await accounts.saveUser(ctx, user);
  await accounts.endSessions(ctx, user);
  for (const grant of await accounts.userApps(ctx, user.id)) await ctx.oidc.revokeGrant(grant);
  await newCode(ctx, user, await accounts.startSession(ctx, res, user), next);
  redirect(res, '/account/recovery');
}

async function forgotPost(ctx, req, res) {
  const form = await readForm(req);
  accounts.checkCsrf(ctx, req, form, null);
  const email = accounts.normEmail(form.email);
  const password = String(form.password || '');
  const request = form.request || '';
  const again = (error, status = 400) => forgotPage(ctx, req, res, { error, email, status, request });
  const problem = accounts.emailProblem(email) || accounts.passwordProblem(ctx, password, email);
  if (problem) return again(problem);
  try {
    await accounts.limit(ctx, 'recover-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.signin_per_ip);
    await accounts.limit(ctx, 'recover-email', email, ctx.cfg.limits.signin_per_email);
  } catch (err) {
    return again(err.message, 429);
  }
  // The same steps and the same words whether or not there is such an account.
  const id = (await accounts.idFor(ctx, email)) || 'u-nobody';
  const user = await accounts.getUser(ctx, id);
  const expected = user && user.recovery ? user.recovery.hash : sha256url('nothing');
  if (!safeEqual(recoveryHash(id, form.code || ''), expected)) return again('That email and recovery code don\'t match an account.', 401);
  await startAgain(ctx, res, user, password, accounts.continueTo(request));
}

async function sendLink(ctx, email) {
  const id = await accounts.idFor(ctx, email);
  const user = id && (await accounts.getUser(ctx, id));
  if (!user) return;
  const token = randomToken(32);
  // `was`: the link stops working as soon as the password is changed in any other way.
  await ctx.store.put(`reset:${sha256url(token)}`, { user: id, was: sha256url(user.password), expires: ctx.now() + LINK_SECONDS * 1000 }, { ttl: LINK_SECONDS });
  await ctx.mail({
    to: email, subject: `Set a new password for ${ctx.cfg.name}`,
    text: `Someone, hopefully you, asked to set a new password for your ${pages.accountAt(ctx.cfg)}.\n\nOpen this link within an hour:\n${ctx.cfg.issuer}/reset?t=${token}\n\nIf it wasn't you, do nothing. Your password stays as it is.\n`,
  });
}

async function emailPost(ctx, req, res) {
  const form = await readForm(req);
  accounts.checkCsrf(ctx, req, form, null);
  const email = accounts.normEmail(form.email);
  if (!ctx.mail) return redirect(res, '/forgot');
  const problem = accounts.emailProblem(email);
  if (problem) return forgotPage(ctx, req, res, { error: problem, email, status: 400 });
  let few = true;
  try {
    await accounts.limit(ctx, 'reset-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.reset_per_ip);
    await accounts.limit(ctx, 'reset-email', email, ctx.cfg.limits.reset_per_email).catch(() => { few = false; }); // quietly: nobody's inbox gets flooded
  } catch (err) {
    return forgotPage(ctx, req, res, { error: err.message, email, status: 429 });
  }
  if (few) ctx.background(sendLink(ctx, email)); // after the answer, so its timing says nothing
  sendHtml(res, 200, pages.message(ctx.cfg, 'Check your email', `If there's an account for ${email}, a link to set a new password is on its way. It works for one hour.`));
}

async function linkRecord(ctx, token) {
  const record = /^[A-Za-z0-9_-]{43}$/.test(token) ? await ctx.store.get(`reset:${sha256url(token)}`) : null;
  const user = record && record.expires > ctx.now() ? await accounts.getUser(ctx, record.user) : null;
  return user && sha256url(user.password) === record.was ? user : null;
}
const deadLink = (ctx, res) => sendHtml(res, 400, pages.message(ctx.cfg, 'This link no longer works', 'Links work once, for an hour. You can ask for a new one.', { link: ['/forgot', 'Get a new link'] }));

async function resetPage(ctx, req, res) {
  const token = new URL(req.url, ctx.cfg.issuer).searchParams.get('t') || '';
  if (!(await linkRecord(ctx, token))) return deadLink(ctx, res); // looking doesn't use it up: mail programs open links too
  sendHtml(res, 200, pages.reset(ctx.cfg, { csrf: accounts.anonymousCsrf(ctx, req, res), token }));
}

async function resetPost(ctx, req, res) {
  const form = await readForm(req);
  accounts.checkCsrf(ctx, req, form, null);
  const token = String(form.t || '');
  const user = await linkRecord(ctx, token);
  if (!user) return deadLink(ctx, res);
  const password = String(form.password || '');
  const problem = accounts.passwordProblem(ctx, password, user.email);
  if (problem) return sendHtml(res, 400, pages.reset(ctx.cfg, { csrf: accounts.anonymousCsrf(ctx, req, res), token, error: problem }));
  if (!(await ctx.store.take(`reset:${sha256url(token)}`))) return deadLink(ctx, res); // used up at once
  await startAgain(ctx, res, user, password, '/account');
}

module.exports = {
  newCode,
  routes: {
    'GET /account/recovery': codePage, 'POST /account/recovery': newCodePost, 'POST /account/recovery/kept': keptPost,
    'POST /account/password': passwordPost,
    'GET /forgot': (ctx, req, res) => forgotPage(ctx, req, res), 'POST /forgot': forgotPost, 'POST /forgot/email': emailPost,
    'GET /reset': resetPage, 'POST /reset': resetPost,
  },
};
