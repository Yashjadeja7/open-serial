'use strict';
// "There's a problem with a story": a plain page anyone can use, and what the owner of this service
// does about it (the moderator token, as for reviews).
//
//   GET, POST /report                      which story, what's wrong, who you are
//   GET  /admin/complaints                 everything reported, newest first
//   POST /admin/complaints/{id}            { "state": "open|answered|upheld|rejected", "note" }
//   POST /admin/sites/{name}/stop          { "why" }: every address of that author answers 451 with this
//   POST /admin/sites/{name}/start
const { HttpError, readForm, readJson, sendJson, sendHtml, clientIp } = require('./http');
const { randomId } = require('./secure');
const accounts = require('./accounts');
const pages = require('./pages');

const KINDS = ['copied', 'illegal', 'other'];
const STATES = ['open', 'answered', 'upheld', 'rejected'];

function makeComplaints(ctx) {
  const iso = () => new Date(ctx.now()).toISOString();

  // The author's address on this service that a report is about, or null.
  function siteOf(address) {
    let u;
    try { u = new URL(address); } catch { return null; }
    const m = u.origin === ctx.cfg.issuer && /^\/(?:@|%40)([a-z0-9-]{3,30})(?:\/|$)/i.exec(u.pathname);
    return m ? m[1].toLowerCase() : null;
  }

  const show = (req, res, form, { error, status = 200 } = {}) => sendHtml(res, status, pages.report(ctx.cfg, { form, error, csrf: accounts.anonymousCsrf(ctx, req, res) }));

  function page(req, res) {
    show(req, res, { url: (new URL(req.url, ctx.cfg.issuer).searchParams.get('url') || '').slice(0, 2000) });
  }

  function problem(f) {
    if (!f.site) return `Please give the story's address. It starts with ${ctx.cfg.issuer}/@`;
    if (!KINDS.includes(f.kind)) return 'Please choose what\'s wrong.';
    if (!f.about) return 'Please say what\'s wrong, in your own words.';
    if (f.kind === 'copied' && !f.work) return 'Please name the original work and where it can be found.';
    if (!f.name) return 'Please give your full name.';
    if (accounts.emailProblem(f.email)) return 'Please give an email address we can answer.';
    if (f.kind === 'copied' && !(f.good_faith && f.accurate)) return 'Please tick both statements. A copyright notice needs them.';
    return null;
  }

  async function post(req, res) {
    const form = await readForm(req);
    accounts.checkCsrf(ctx, req, form, null);
    const text = (k, max) => String(form[k] || '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
    const f = {
      url: text('url', 2000), site: siteOf(text('url', 2000)), kind: text('kind', 20), about: text('about', 5000), work: text('work', 5000),
      name: text('name', 200), email: text('email', 254), contact: text('contact', 500), good_faith: form.good_faith === '1', accurate: form.accurate === '1',
    };
    const error = problem(f);
    if (error) return show(req, res, f, { error, status: 400 });
    try {
      await accounts.limit(ctx, 'report-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.reports_per_ip);
    } catch (err) {
      return show(req, res, f, { error: err.message, status: 429 });
    }
    if (f.kind !== 'copied') { delete f.work; delete f.good_faith; delete f.accurate; }
    const id = randomId('R-', 8).toUpperCase();
    const complaint = { id, at: iso(), state: 'open', ...f };
    await ctx.store.put(`complaint:${id}`, complaint);
    await ctx.store.setAdd('complaints', id);
    if (ctx.mail && ctx.cfg.contact) {
      ctx.background(ctx.mail({
        to: ctx.cfg.contact, replyTo: f.email, subject: `Report ${id} about @${f.site}`,
        text: Object.entries(complaint).map(([k, v]) => `${k}: ${v}`).join('\n\n'),
      }));
    }
    sendHtml(res, 200, pages.reportDone(ctx.cfg, { id, email: f.email }));
  }

  // ---------- the owner of this service ----------

  async function list(req, res) {
    await ctx.requireAdmin(req);
    const ids = await ctx.store.setMembers('complaints');
    const complaints = (await ctx.store.getMany(ids.map((i) => `complaint:${i}`))).filter(Boolean).sort((a, b) => (a.at < b.at ? 1 : -1));
    sendJson(res, 200, { complaints });
  }

  async function answer(req, res, id) {
    await ctx.requireAdmin(req);
    const complaint = await ctx.store.get(`complaint:${id}`);
    if (!complaint) throw new HttpError(404, 'not_found', 'No such report');
    const body = (await readJson(req, 64 * 1024)) || {};
    if (!STATES.includes(body.state)) throw new HttpError(422, 'invalid_request', `state must be one of ${STATES.join(', ')}`);
    Object.assign(complaint, { state: body.state, ...(body.note === undefined ? {} : { note: String(body.note).slice(0, 5000) }), changed: iso() });
    await ctx.store.put(`complaint:${id}`, complaint);
    sendJson(res, 200, complaint);
  }

  async function stopOrStart(req, res, name, action) {
    await ctx.requireAdmin(req);
    if (!(await ctx.store.get(`name:${name}`))) throw new HttpError(404, 'not_found', 'Nobody has that address');
    if (action === 'start') await ctx.store.del(`stopped:${name}`);
    else {
      const why = String(((await readJson(req, 64 * 1024)) || {}).why || '').trim().slice(0, 1000);
      if (!why) throw new HttpError(422, 'invalid_request', 'Say why: readers and the author will see it');
      await ctx.store.put(`stopped:${name}`, { why, at: iso() });
    }
    sendJson(res, 200, { name, stopped: action === 'stop' });
  }

  return {
    routes: {
      'GET /report': (c, req, res) => page(req, res),
      'POST /report': (c, req, res) => post(req, res),
      'GET /admin/complaints': (c, req, res) => list(req, res),
    },
    patterns: [
      ['POST', /^\/admin\/complaints\/(R-[A-Z0-9]{8})$/, (req, res, m) => answer(req, res, m[1])],
      ['POST', /^\/admin\/sites\/([a-z0-9-]{3,30})\/(stop|start)$/, (req, res, m) => stopOrStart(req, res, m[1], m[2])],
    ],
  };
}

module.exports = { makeComplaints };
