// The host's own web pages: the connect page (monetization §7), sign-in, the pretend card form of
// the test adapter, the recovery code, and the "copy your link" page.
//
// Plain server-made HTML: no outside scripts, fonts or pictures. Every page is sent with a strict
// Content-Security-Policy; the only script is a few lines for the Copy button, allowed by a nonce.
// Accessible: real headings, labels on every field, errors announced, works without JavaScript.

export const h = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STYLE = `
:root{color-scheme:light dark;--fg:#1b1b1f;--bg:#fbfaf7;--muted:#5d5d66;--line:#d9d6cf;--accent:#1f5fae;--accent-fg:#fff;--warn:#8a4b00;--warn-bg:#fff3dc;--ok:#1f6b3a;--card:#fff}
@media (prefers-color-scheme:dark){:root{--fg:#ecebe6;--bg:#16161a;--muted:#a9a8b1;--line:#3a3a42;--accent:#7fb0ff;--accent-fg:#0d1a2e;--warn:#ffcf8a;--warn-bg:#3a2a10;--ok:#8fdca8;--card:#1f1f25}}
*{box-sizing:border-box}
body{margin:0;font:1.05rem/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--fg);background:var(--bg)}
main{max-width:38rem;margin:0 auto;padding:1.25rem 1rem 3rem}
h1{font-size:1.45rem;line-height:1.25;margin:.5rem 0 1rem}
h2{font-size:1.1rem;margin:1.5rem 0 .5rem}
p{margin:.5rem 0}
.site{color:var(--muted);font-size:.92rem;margin:0}
.test{background:var(--warn-bg);color:var(--warn);border:2px dashed var(--warn);padding:.5rem .75rem;border-radius:.5rem;font-weight:700;margin:.5rem 0 1rem}
.box{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:1rem;margin:1rem 0}
.who{border-left:4px solid var(--accent)}
.option{display:grid;gap:.25rem}
.option + .option{margin-top:.75rem;padding-top:.75rem;border-top:1px solid var(--line)}
.price{font-size:1.15rem;font-weight:700}
.was{text-decoration:line-through;color:var(--muted);font-weight:400;margin-left:.4rem}
.small{font-size:.9rem;color:var(--muted)}
.error{background:var(--warn-bg);color:var(--warn);border-radius:.5rem;padding:.6rem .8rem;font-weight:600}
.done{color:var(--ok);font-weight:700}
label{display:block;font-weight:600;margin:.6rem 0 .2rem}
input[type=text],input[type=email],input[type=password],input[type=url],select{width:100%;font:inherit;padding:.55rem .65rem;border:1px solid var(--line);border-radius:.45rem;background:var(--bg);color:var(--fg)}
input[readonly]{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.9rem}
button{font:inherit;font-weight:650;border-radius:.5rem;padding:.6rem 1.1rem;border:1px solid var(--accent);background:var(--accent);color:var(--accent-fg);cursor:pointer;margin-top:.5rem}
button.secondary{background:transparent;color:var(--accent)}
button.link{border:0;background:none;color:var(--accent);padding:0;text-decoration:underline;margin:0}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.row{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
details{margin:.75rem 0}
summary{cursor:pointer;font-weight:600}
.code{font:700 1.35rem/1.4 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.05em;background:var(--card);border:1px solid var(--line);padding:.6rem .8rem;border-radius:.5rem;display:inline-block}
nav.currency a{margin-right:.75rem}
a{color:var(--accent)}
`;

const COPY_SCRIPT = `for(const b of document.querySelectorAll('[data-copy]')){b.addEventListener('click',async()=>{const i=document.getElementById(b.dataset.copy);i.select();try{await navigator.clipboard.writeText(i.value);b.textContent='Copied';}catch{document.execCommand('copy');b.textContent='Copied';}});}`;

export function layout({ title, body, nonce, testMode, site, script = false }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${h(title)}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<main id="main">
${site ? `<p class="site">${h(site)}</p>` : ''}
${testMode ? '<p class="test" role="note">Test mode: no real money is taken. Use the test card 4242 4242 4242 4242.</p>' : ''}
${body}
</main>
${script ? `<script nonce="${nonce}">${COPY_SCRIPT}</script>` : ''}
</body>
</html>`;
}

const hidden = (name, value) => `<input type="hidden" name="${h(name)}" value="${h(value)}">`;

export function form(action, fields, inner, { cls = '', label = '' } = {}) {
  return `<form method="post" action="${h(action)}"${cls ? ` class="${cls}"` : ''}${label ? ` aria-label="${h(label)}"` : ''}>${Object.entries(fields).map(([k, v]) => hidden(k, v)).join('')}${inner}</form>`;
}

export const errorBox = (message) => (message ? `<p class="error" role="alert">${h(message)}</p>` : '');

// Who is asking and where the reader goes next (MUST be shown, monetization §7 steps 2-3).
export function whoBox({ app, action, novelTitle, siteHost }) {
  if (!app) return '';
  const what = {
    unlock: 'wants to unlock this for you, in the app.',
    gift: 'wants to help you buy a gift.',
    signin: `wants to sign you in to ${siteHost}, so you can comment from the app. The sign-in only works on ${siteHost}.`,
    restore: `wants your access to <em>${h(novelTitle)}</em>: everything you bought or subscribed to.`,
  }[action];
  return `<div class="box who"><p><strong>${h(app.name)}</strong> ${action === 'restore' ? what : h(what)}</p><p class="small">Afterwards you'll be sent back to <strong>${h(app.returnLabel)}</strong>.</p></div>`;
}

export function accountBox({ reader, csrf, flowId, local, required, purpose }) {
  if (reader) {
    return `<div class="box"><div class="row"><span>Signed in as <strong>${h(reader.name)}</strong> (${h(reader.email)})</span>${form(local('/unlock/signout'), { csrf, flow: flowId }, '<button class="link" type="submit">Sign out</button>')}</div></div>`;
  }
  const signin = form(
    local('/unlock/signin'),
    { csrf, flow: flowId },
    `<label for="si-email">Email</label><input id="si-email" name="email" type="email" autocomplete="email" required>
<label for="si-password">Password</label><input id="si-password" name="password" type="password" autocomplete="current-password" required>
<button type="submit">Sign in</button>`,
    { label: 'Sign in' },
  );
  const register = form(
    local('/unlock/register'),
    { csrf, flow: flowId },
    `<label for="rg-name">Name shown next to your comments</label><input id="rg-name" name="name" type="text" autocomplete="nickname" maxlength="50" required>
<label for="rg-email">Email</label><input id="rg-email" name="email" type="email" autocomplete="email" required>
<label for="rg-password">Password (at least 10 characters)</label><input id="rg-password" name="password" type="password" autocomplete="new-password" minlength="10" required>
<button type="submit">Create account</button>`,
    { label: 'Create account' },
  );
  const intro = required ? `<h2>Sign in first</h2><p>${h(purpose)}</p>` : `<details><summary>Sign in (optional)</summary><p class="small">${h(purpose)}</p>`;
  const close = required ? '' : '</details>';
  return `<div class="box">${intro}${signin}<h2>New here?</h2>${register}${close}</div>`;
}

// Back to the app. `failed` (monetization 7.10): the host can't complete the request and the reader
// can't fix it on the page, so the app hears error=failed rather than error=cancelled.
export function cancelForm({ local, csrf, flowId, app, failed = false }) {
  if (failed && app) return form(local('/unlock/cancel'), { csrf, flow: flowId, why: 'failed' }, `<button class="secondary" type="submit">Go back to ${h(app.name)}</button>`);
  return form(local('/unlock/cancel'), { csrf, flow: flowId }, `<button class="secondary" type="submit">Cancel${app ? ` and go back to ${h(app.name)}` : ''}</button>`);
}

// One way to pay, with the total, the fee and what reaches the author (monetization 11.1-11.2).
export function optionBlock(o, { local, csrf, flowId, currency }) {
  const head = `<p><strong>${h(o.title)}</strong>${o.kind ? ` <span class="small">· ${h(o.kind)}</span>` : ''}</p>${o.description ? `<p class="small">${h(o.description)}</p>` : ''}${o.note ? `<p class="small">${h(o.note)}</p>` : ''}`;
  if (o.unavailable) return `<div class="option">${head}<p class="small">${h(o.unavailable)}</p></div>`;
  if (o.free) {
    const pick = o.choices
      ? `<label for="pick-${h(o.key)}">Chapter to open</label><select id="pick-${h(o.key)}" name="entry" required>${o.choices.map((c) => `<option value="${h(c.id)}">${h(c.label)}</option>`).join('')}</select>`
      : '';
    return `<div class="option">${head}${form(local('/unlock/choose'), { csrf, flow: flowId, option: o.key }, `${pick}<button type="submit">${h(o.button)}</button>`)}</div>`;
  }
  const flex = o.flexible
    ? `<label for="amt-${h(o.key)}">Amount (${h(currency)}, at least ${h(o.priceText)})</label><input id="amt-${h(o.key)}" name="amount" type="text" inputmode="decimal" value="${h(o.amountMajor)}" required>`
    : '';
  return `<div class="option">${head}<p class="price">${h(o.priceText)}${o.wasText ? `<span class="was" aria-label="usual price">${h(o.wasText)}</span> <span class="small">sale until ${h(o.until)}</span>` : ''}</p>
<p class="small">${h(o.feeText)}</p>${form(local('/unlock/choose'), { csrf, flow: flowId, option: o.key, currency }, `${flex}<button type="submit">${h(o.button)}</button>`)}</div>`;
}

export function currencyNav({ currencies, currency, local, flowId }) {
  if (currencies.length < 2) return '';
  return `<nav class="currency small" aria-label="Currency">Pay in: ${currencies
    .map((c) => (c === currency ? `<strong aria-current="true">${h(c)}</strong>` : `<a href="${h(local(`/unlock?flow=${encodeURIComponent(flowId)}&currency=${encodeURIComponent(c)}`))}">${h(c)}</a>`))
    .join(' ')}</nav>`;
}

// The pretend card form of the test adapter.
export function testCardForm({ local, csrf, saleId, summary }) {
  return `<h1>Pay (test mode)</h1>
<div class="box"><p>${h(summary.what)}</p><p class="price">Total: ${h(summary.total)}</p><p class="small">${h(summary.fee)}</p></div>
${form(
  local('/unlock/return'),
  { csrf, sale: saleId },
  `<label for="card">Test card number</label><input id="card" name="card" type="text" inputmode="numeric" autocomplete="off" value="4242 4242 4242 4242" aria-describedby="card-help" required>
<p id="card-help" class="small">4242 4242 4242 4242 pays. 4000 0000 0000 0002 is declined. No real card works here.</p>
<button type="submit">Pay ${h(summary.total)} (test)</button>`,
)}`;
}

export function copyBox({ id, label, value, warning }) {
  return `<label for="${h(id)}">${h(label)}</label><div class="row"><input id="${h(id)}" type="text" readonly value="${h(value)}"><button type="button" data-copy="${h(id)}">Copy</button></div>${warning ? `<p class="small">${h(warning)}</p>` : ''}`;
}
