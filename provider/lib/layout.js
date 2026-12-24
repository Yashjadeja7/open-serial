'use strict';
// What every page shares: the look, the frame around the page, and small pieces of form.
// Ink on white, light or dark by the device's setting. The device's own fonts, nothing from other sites.
const { sha256url } = require('./secure');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CSS = `:root{color-scheme:light dark;--bg:#fff;--ink:#111;--muted:#5f5f64;--line:#e3e3df;--edge:#85858b;--soft:#f3f3f1;--err:#b8201a;--err-soft:#fde8e6}
@media (prefers-color-scheme:dark){:root{--bg:#101013;--ink:#f5f5f2;--muted:#a9a9b2;--line:#303037;--edge:#7c7c86;--soft:#1f1f25;--err:#ff9f96;--err-soft:#431c19}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header,main,footer{max-width:36rem;margin:0 auto;padding:0 1.25rem}header{display:flex;justify-content:space-between;align-items:center;gap:1rem;min-height:4rem}
header a{color:var(--ink);text-decoration:none;font-weight:700;display:inline-flex;align-items:center;min-height:2.75rem}header a:hover{text-decoration:underline}
main{padding-top:1.5rem;padding-bottom:3rem}h1{font-size:clamp(1.75rem,1.45rem + 1.5vw,2.25rem);line-height:1.12;letter-spacing:-.02em;font-weight:800;margin:0 0 1rem;text-wrap:balance;overflow-wrap:anywhere}
h2{font-size:1.25rem;line-height:1.25;letter-spacing:-.01em;margin:2.75rem 0 .5rem}p{margin:.5rem 0 1rem;overflow-wrap:anywhere}a{color:inherit;text-underline-offset:3px}.muted{color:var(--muted)}small,.hint{display:block;color:var(--muted);font-size:.9375rem;margin:.35rem 0 0}
label,legend{display:block;font-weight:600;margin:1.25rem 0 .35rem;padding:0}fieldset{border:0;margin:1.25rem 0;padding:0;min-width:0}.row+.hint,form+.hint{margin-top:1rem}
input:not([type=checkbox],[type=radio]),textarea{width:100%;font:inherit;min-height:3rem;padding:.65rem .8rem;border:1px solid var(--edge);border-radius:.6rem;background:var(--bg);color:var(--ink)}textarea{min-height:7rem;resize:vertical;display:block}
.check{display:flex;gap:.7rem;align-items:flex-start;font-weight:400;margin:.9rem 0}.check input{margin:.15rem 0 0;width:1.25rem;height:1.25rem;flex:none;accent-color:var(--ink)}
button,.button{font:inherit;font-weight:700;min-height:3rem;padding:.6rem 1.3rem;border-radius:.75rem;border:1px solid var(--ink);background:var(--ink);color:var(--bg);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;text-decoration:none}
button:hover,.button:hover{opacity:.85}.plain{background:transparent;color:var(--ink);border-color:var(--edge)}.danger{background:var(--err);border-color:var(--err)}[hidden]{display:none!important}
.row{display:flex;gap:.75rem;flex-wrap:wrap;align-items:center;margin-top:1.5rem}:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.error,.done{padding:.75rem 1rem;border-radius:.6rem;background:var(--soft)}.error{background:var(--err-soft)}
.apps{list-style:none;margin:0;padding:0}.apps li{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.75rem 0;border-top:1px solid var(--line)}.apps li:first-child{border-top:0}.apps span{min-width:0;overflow-wrap:anywhere}
details{border-top:1px solid var(--line)}details:last-of-type{border-bottom:1px solid var(--line)}summary{cursor:pointer;font-weight:600;padding:.8rem 0}details form{padding-bottom:1.25rem}details label:first-of-type{margin-top:.25rem}
.code{font:700 clamp(1.15rem,5.2vw,1.75rem)/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;padding:1.25rem;background:var(--soft);border-radius:.75rem;text-align:center;user-select:all;-webkit-user-select:all;overflow-wrap:normal;white-space:nowrap}
@supports selector(:has(a)){form:not(:has([value=copied]:checked)) .copied{display:none}}
footer{display:flex;gap:1.25rem;flex-wrap:wrap;color:var(--muted);font-size:.9375rem;padding-top:1rem;padding-bottom:2rem;border-top:1px solid var(--line)}
@media (max-width:30rem){form>.row button,.start .button{flex:1 1 auto}}`;
const CSS_VERSION = sha256url(CSS).slice(0, 8);

function layout(cfg, title, body, { user, plain = false } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(cfg.name)}</title><link rel="stylesheet" href="/assets/style.css?v=${CSS_VERSION}"><meta name="robots" content="noindex"></head>
<body><header><a href="/">${esc(cfg.name)}</a>${plain ? '' : user ? '<a href="/account">Your account</a>' : '<a href="/signin">Sign in</a>'}</header>
<main>${body}</main><footer><a href="/about">How it works</a><a href="/report">Report a story</a></footer></body></html>`;
}

const hidden = (name, value) => (value ? `<input type="hidden" name="${esc(name)}" value="${esc(value)}">` : '');
const errorBox = (text) => (text ? `<p class="error" role="alert">${esc(text)}</p>` : '');
const check = (name, checked, words) => `<label class="check"><input type="checkbox" name="${name}" value="1"${checked ? ' checked' : ''}><span>${words}</span></label>`;
const email = (value = '') => `<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" autocapitalize="none" required maxlength="254" value="${esc(value)}">`;
const newPassword = (cfg, name = 'password', label = 'Password') => `<label for="${name}">${label}</label><input id="${name}" name="${name}" type="password" autocomplete="new-password" required minlength="${esc(cfg.passwords.min_length)}" maxlength="200" aria-describedby="${name}-hint">
<small id="${name}-hint">At least ${esc(cfg.passwords.min_length)} characters.</small>`;
const oldPassword = (id = 'password', label = 'Password') => `<label for="${id}">${label}</label><input id="${id}" name="password" type="password" autocomplete="current-password" required maxlength="200">`;

module.exports = { esc, CSS, layout, hidden, errorBox, check, email, newPassword, oldPassword };
