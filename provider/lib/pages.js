'use strict';
// The provider's few web pages: sign in, create an account, allow an app, your account, delete.
// Plain HTML forms, no scripts, every value escaped. Words follow readers §2 (no "JSON", "URL"…).

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CSS = `:root{color-scheme:light dark;--bg:#fbfaf7;--fg:#1d1b18;--muted:#5d5850;--line:#d9d4ca;--accent:#2f5d50;--accent-fg:#fff;--warn:#8a3b12;--card:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#161513;--fg:#ece8e1;--muted:#aaa49a;--line:#3a3732;--accent:#8cc7b4;--accent-fg:#10201b;--warn:#f0a77a;--card:#1f1d1a}}
*{box-sizing:border-box}html{font-size:100%}body{margin:0;background:var(--bg);color:var(--fg);font:1rem/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header,main,footer{max-width:36rem;margin:0 auto;padding:1rem 1.25rem}header{display:flex;justify-content:space-between;align-items:baseline;gap:1rem;border-bottom:1px solid var(--line)}
header a{color:var(--fg);text-decoration:none;font-weight:600}nav a{font-weight:400;margin-left:1rem}h1{font-size:1.5rem;line-height:1.25;margin:1.25rem 0 .75rem}h2{font-size:1.1rem;margin:2rem 0 .5rem}
p,ul{margin:.5rem 0 1rem}a{color:var(--accent)}.muted{color:var(--muted);font-size:.95rem}.card{background:var(--card);border:1px solid var(--line);border-radius:.6rem;padding:1rem 1.1rem;margin:1rem 0}
label{display:block;font-weight:600;margin:1rem 0 .3rem}input[type=text],input[type=email],input[type=password],input[type=url]{width:100%;font:inherit;padding:.6rem .7rem;border:1px solid var(--line);border-radius:.4rem;background:var(--bg);color:var(--fg)}
.check{display:flex;gap:.6rem;align-items:flex-start;font-weight:400;margin:1rem 0}.check input{margin-top:.3rem;width:1.1rem;height:1.1rem;flex:none}
button{font:inherit;font-weight:600;padding:.65rem 1.2rem;border-radius:.4rem;border:1px solid var(--accent);background:var(--accent);color:var(--accent-fg);cursor:pointer}
button.secondary{background:transparent;color:var(--accent)}button.danger{background:var(--warn);border-color:var(--warn);color:var(--accent-fg)}.row{display:flex;gap:.75rem;flex-wrap:wrap;margin-top:1.25rem}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.error{border-left:4px solid var(--warn);padding:.5rem .8rem;background:var(--card)}.scopes li{margin:.4rem 0}
.apps{list-style:none;padding:0}.apps li{display:flex;justify-content:space-between;align-items:center;gap:1rem;border-top:1px solid var(--line);padding:.6rem 0}footer{color:var(--muted);font-size:.9rem;border-top:1px solid var(--line);margin-top:2rem}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}`;

function layout(cfg, title, body, { user } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${esc(cfg.name)}</title><link rel="stylesheet" href="/assets/style.css"><meta name="robots" content="noindex"></head>
<body><header><a href="/">${esc(cfg.name)}</a><nav>${user ? `<a href="/account">Your account</a>` : `<a href="/signin">Sign in</a>`}</nav></header>
<main>${body}</main><footer><p>An Open Serial account provider: one sign-in for your reading apps, your Library on every device. <a href="/about">How it works</a></p></footer></body></html>`;
}

const hidden = (name, value) => (value ? `<input type="hidden" name="${esc(name)}" value="${esc(value)}">` : '');
const errorBox = (msg) => (msg ? `<p class="error" role="alert">${esc(msg)}</p>` : '');

function home(cfg, { user }) {
  return layout(cfg, 'Welcome', `<h1>${esc(cfg.name)}</h1>
<p>One account for every Open Serial reading app. Sign in from any app to keep your Library, reading place, bookmarks and highlights the same on your phone, tablet and computer.</p>
${user ? `<p>You're signed in as <strong>${esc(user.name)}</strong>. <a href="/account">Go to your account</a>.</p>` : `<div class="row"><a href="/signup">Create an account</a><a href="/signin">Sign in</a></div>`}
<p class="muted">You can download your Library or delete your account at any time.</p>`, { user });
}

function about(cfg, { user }) {
  return layout(cfg, 'How it works', `<h1>How it works</h1>
<h2>Your Library</h2><p>Your Library (what you follow, where you are, bookmarks, highlights, notes and shelves) is private. Only apps you allow can read it, and it is never shown to anyone or used for advertising.</p>
<p>Personal links to chapters you bought are stored encrypted, and only apps you allow to "sync your personal links" ever receive them. You can turn that off in your account.</p>
<h2>Reviews</h2><p>Reviews you write are public and stay yours: authors can reply on their own site, but can't remove them. We remove reviews only for abuse.</p>
<p>A review is marked <strong>read it</strong> when your synced Library showed you'd finished at least one chapter of that novel at least ${esc(cfg.reviews.verified_after_hours)} hours before you wrote or last edited it. New accounts can post reviews after ${esc(cfg.reviews.min_account_age_hours)} hours, and at most ${esc(cfg.reviews.per_day)} a day.</p>
<h2>Popularity numbers</h2><p>We publish totals per novel (followers, readers this week and month, chapters read, readers per chapter, star ratings), never anything about one reader. Any number describing fewer than ${esc(cfg.stats.threshold)} readers is left out. Each account counts once per novel, however many devices or apps it uses; accounts younger than ${esc(cfg.stats.min_account_age_days)} days aren't counted. You can opt out in your account.</p>
<h2 id="export">Your export</h2><p>"Download everything" in your account gives you one Library file, with your personal links, that any reader app or provider can import. The reviews you wrote are inside it, under <code>extensions</code>, keyed by the address of this section: <code>{ "reviews": … }</code>, a standard reviews file. Apps that don't know about it ignore it.</p>`, { user });
}

function signin(cfg, { csrf, email = '', error, request, appName }) {
  return layout(cfg, 'Sign in', `<h1>Sign in${appName ? ` to continue to ${esc(appName)}` : ''}</h1>${errorBox(error)}
<form method="post" action="/signin">${hidden('csrf', csrf)}${hidden('request', request)}
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required maxlength="254" value="${esc(email)}">
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200">
<div class="row"><button type="submit">Sign in</button></div></form>
<p>New here? <a href="/signup${request ? `?request=${encodeURIComponent(request)}` : ''}">Create an account</a></p>`);
}

function signup(cfg, { csrf, email = '', name = '', error, request }) {
  return layout(cfg, 'Create an account', `<h1>Create an account</h1>${errorBox(error)}
<form method="post" action="/signup">${hidden('csrf', csrf)}${hidden('request', request)}
<label for="name">Display name</label><input id="name" name="name" type="text" autocomplete="nickname" required maxlength="100" value="${esc(name)}">
<p class="muted">Shown on your reviews and to apps you sign in to. It doesn't have to be your real name.</p>
<label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required maxlength="254" value="${esc(email)}">
<p class="muted">Only used to sign in. Never shown to anyone, apps included.</p>
<label for="password">Password</label><input id="password" name="password" type="password" autocomplete="new-password" required minlength="${esc(cfg.passwords.min_length)}" maxlength="200">
<p class="muted">At least ${esc(cfg.passwords.min_length)} characters.</p>
<label class="check"><input type="checkbox" name="count" value="1"${cfg.stats.count_by_default ? ' checked' : ''}><span>Count my reading in popularity totals (only totals, like "1,240 followers", never anything about me).</span></label>
<div class="row"><button type="submit">Create account</button></div></form>
<p>Already have one? <a href="/signin${request ? `?request=${encodeURIComponent(request)}` : ''}">Sign in</a></p>`);
}

const SCOPE_WORDS = {
  profile: 'See your display name and picture',
  'openserial:library': 'Keep your Library in sync: novels and authors you follow, where you are in each, bookmarks, highlights, notes and shelves',
  'openserial:reviews': 'Post, edit and delete reviews in your name',
};

function consent(cfg, { user, csrf, request, app, scopes, privateRequested, privateAllowed, returnTo }) {
  const host = (() => { try { const u = new URL(app.client_id); return u.host; } catch { return ''; } })();
  const back = (() => { try { const u = new URL(returnTo); return /^https?:$/.test(u.protocol) ? u.host : 'the app'; } catch { return 'the app'; } })();
  const items = scopes.filter((s) => SCOPE_WORDS[s]).map((s) => `<li>${esc(SCOPE_WORDS[s])}</li>`).join('');
  const privateBlock = privateRequested
    ? privateAllowed
      ? `<label class="check"><input type="checkbox" name="private" value="1" checked><span><strong>Also sync personal links to chapters you bought.</strong> Anyone holding one of these links can read what you paid for, so only allow apps you trust. Without this, the app still syncs everything else and your links stay safe here.</span></label>`
      : `<p class="muted">The app also asked to sync your personal links to chapters you bought. You've turned that off in your account, so it won't get them.</p>`
    : '';
  return layout(cfg, 'Allow access', `<h1>${esc(app.name)} wants to use your ${esc(cfg.name)} account</h1>
<p class="muted">The app's address is ${esc(host)}${app.website ? ` · <a href="${esc(app.website)}" rel="noopener noreferrer">its website</a>` : ''}. After you answer you'll go back to ${esc(back)}.</p>
<div class="card"><p>Signed in as <strong>${esc(user.name)}</strong>. It will be able to:</p><ul class="scopes">${items || '<li>Know it\'s you (your account id)</li>'}</ul>
<form method="post" action="/authorize/decision">${hidden('csrf', csrf)}${hidden('request', request)}${privateBlock}
<div class="row"><button type="submit" name="decision" value="allow">Allow</button><button type="submit" name="decision" value="deny" class="secondary">Cancel</button></div></form></div>
<p class="muted">You can remove an app's access at any time in your account.</p>`, { user });
}

function account(cfg, { user, csrf, apps, message, error }) {
  const appList = apps.length
    ? `<ul class="apps">${apps.map((a) => `<li><span><strong>${esc(a.client_name)}</strong><br><span class="muted">${esc(new URL(a.client_id).host)} · since ${esc(a.created.slice(0, 10))}${a.scope.includes('openserial:library-private') ? ' · has your personal links' : ''}${a.scope.includes('openserial:reviews') ? ' · can post reviews' : ''}</span></span>
<form method="post" action="/account/apps/revoke">${hidden('csrf', csrf)}${hidden('grant', a.id)}<button type="submit" class="secondary">Remove</button></form></li>`).join('')}</ul>`
    : '<p class="muted">No apps yet. Sign in from a reading app to sync your Library.</p>';
  return layout(cfg, 'Your account', `<h1>Your account</h1>${message ? `<p class="card" role="status">${esc(message)}</p>` : ''}${errorBox(error)}
<h2>Public profile</h2><form method="post" action="/account/profile">${hidden('csrf', csrf)}
<label for="name">Display name</label><input id="name" name="name" type="text" required maxlength="100" value="${esc(user.name)}">
<label for="picture">Picture (optional, a link starting with https)</label><input id="picture" name="picture" type="url" maxlength="500" value="${esc(user.picture || '')}">
<div class="row"><button type="submit">Save profile</button></div></form>
<h2>Privacy</h2><form method="post" action="/account/settings">${hidden('csrf', csrf)}
<label class="check"><input type="checkbox" name="sync_private" value="1"${user.settings.sync_private ? ' checked' : ''}><span>Sync personal links to chapters I bought (stored encrypted; only apps I allow get them). Turning this off deletes the copies stored here; your apps keep theirs.</span></label>
<label class="check"><input type="checkbox" name="count" value="1"${user.settings.count_in_stats ? ' checked' : ''}><span>Count my reading in popularity totals (totals only, never about me).</span></label>
<div class="row"><button type="submit">Save privacy settings</button></div></form>
<h2>Apps with access</h2>${appList}
<h2>Your data</h2><p>Download your Library (with your personal links: keep the file as safe as a password) and your reviews.</p>
<form method="post" action="/account/export">${hidden('csrf', csrf)}<div class="row"><button type="submit" class="secondary">Download my data</button></div></form>
<h2>Leave</h2><div class="row"><form method="post" action="/signout">${hidden('csrf', csrf)}<button type="submit" class="secondary">Sign out</button></form><a href="/account/delete">Delete my account</a></div>`, { user });
}

function deletePage(cfg, { user, csrf, error }) {
  return layout(cfg, 'Delete your account', `<h1>Delete your account</h1>${errorBox(error)}
<div class="card"><p><strong>First, download your data.</strong> It has your whole Library, including personal links to chapters you bought, so you can import it into another app or provider and keep reading.</p>
<form method="post" action="/account/export">${hidden('csrf', csrf)}<button type="submit">Download my data</button></form></div>
<p>Deleting removes your account, your synced Library, your reviews and every app's access, straight away. It can't be undone.</p>
<form method="post" action="/account/delete">${hidden('csrf', csrf)}
<label for="password">Your password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200">
<label class="check"><input type="checkbox" name="confirm" value="1" required><span>I have downloaded my data, or I don't need it.</span></label>
<div class="row"><button type="submit" class="danger">Delete everything</button><a href="/account">Keep my account</a></div></form>`, { user });
}

function message(cfg, title, text, { user } = {}) {
  return layout(cfg, title, `<h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="/">Home</a></p>`, { user });
}

module.exports = { esc, CSS, home, about, signin, signup, consent, account, deletePage, message };
