'use strict';
// The provider's web pages. Plain HTML forms that work without scripts, every value escaped, few and
// plain words (readers §2: no "JSON", "URL"…), and each says what's kept and who can see it.
const { sha256 } = require('./secure');
const { esc, CSS, layout, hidden, errorBox, check, email, newPassword, oldPassword } = require('./layout');

const accountAt = (cfg) => `${cfg.name.replace(/ accounts?$/i, '')} account`; // "Open Serial account", also when the name is "Open Serial accounts"
const ask = (request) => (request ? `?request=${encodeURIComponent(request)}` : '');
const size = (bytes) => (bytes < 1e5 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1).replace(/\.0$/, '')} MB`);
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/ /g, '\u00a0');
const link = (address) => `<a href="${esc(address)}">${esc(address.replace(/^https?:\/\//, ''))}</a>`;

function home(cfg, { user }) {
  return layout(cfg, 'Welcome', `<h1>One account for reading and writing</h1>
<p>Your Library and your writing desk are the same on every device, and your own novels can go online from here.</p>
${user ? `<p>You're signed in as <strong>${esc(user.name)}</strong>.</p><div class="row start"><a class="button" href="/account">Your account</a></div>`
    : '<div class="row start"><a class="button" href="/signup">Create an account</a><a class="button plain" href="/signin">Sign in</a></div>'}`, { user, plain: !user });
}

function about(cfg, { user }) {
  const { reviews, stats } = cfg;
  return layout(cfg, 'How it works', `<h1>How it works</h1>
<h2>Your Library</h2><p>What you follow, your place, bookmarks, highlights and notes. Private: only apps you allow can read it. Personal links to chapters you bought are stored encrypted, and you can turn them off in your account.</p>
<h2>Your writing desk</h2><p>Your novels, drafts included. Private: only apps you allow can open it. It's stored encrypted; we hold the key, because we have to hand it back to you, and we don't read it. The seal that signs your novels never comes here, except as a copy locked with a phrase only you know, if you keep one.</p>
<h2>Novels you put online</h2><p>They're at your own address here, for everyone to read. A chapter with a later date can't be seen or found before that date. You can take everything down at any time.</p>
<p>Your writing app can show you how often each novel's page and chapters were opened, and which of your own ad or newsletter links brought visits. We count openings and keep nothing about who opened them. Only you get these numbers, and they're deleted when you take your novels down.</p>
<h2>Reviews</h2><p>Public, and yours. Authors can answer on their own site but can't remove them; we do so only for abuse. A review says <strong>read it</strong> if your Library showed a finished chapter at least ${esc(reviews.verified_after_hours)} hours before. New accounts can write reviews after ${esc(reviews.min_account_age_hours)} hours, at most ${esc(reviews.per_day)} a day.</p>
<h2>Popularity numbers</h2><p>We publish totals for each novel: followers, readers, chapters read, stars. Never anything about one reader, and no number below ${esc(stats.threshold)}. Accounts count after ${esc(stats.min_account_age_days)} days, once per novel. You can opt out in your account.</p>
<h2 id="export">Your downloads</h2><p>"Download my reading" gives one Library file that any reading app or account service can import, with your personal links. Your reviews are inside it, under <code>extensions</code>, keyed by the address of this section: <code>{ "reviews": … }</code>, a standard reviews file. "Download my writing" gives a ZIP of your writing desk, everything you put online, and its numbers.</p>
<h2 id="report">Problems with a story</h2><p>If a story here was copied from you or breaks the law, <a href="/report">report it</a>. If the report is right, we stop the author's address.${cfg.contact ? ` You can also write to <a href="mailto:${esc(cfg.contact)}">${esc(cfg.contact)}</a>.` : ''}</p>`, { user });
}

// ---------- signing in ----------

function signin(cfg, { csrf, email: address, error, request, appName }) {
  return layout(cfg, 'Sign in', `<h1>Sign in${appName ? ` to continue to ${esc(appName)}` : ''}</h1>${errorBox(error)}
<form method="post" action="/signin">${hidden('csrf', csrf)}${hidden('request', request)}${email(address)}${oldPassword()}
<div class="row"><button type="submit">Sign in</button><a href="/forgot${ask(request)}">Forgot your password?</a></div></form>
<h2>New here?</h2><p>One account for reading and writing.</p><p><a class="button plain" href="/signup${ask(request)}">Create an account</a></p>`, { plain: true });
}

function signup(cfg, { csrf, email: address, name = '', error, request, appName }) {
  return layout(cfg, 'Create your account', `<h1>Create your account${appName ? ` to continue to ${esc(appName)}` : ''}</h1>${errorBox(error)}
<form method="post" action="/signup">${hidden('csrf', csrf)}${hidden('request', request)}
<label for="name">Name</label><input id="name" name="name" type="text" autocomplete="nickname" required maxlength="100" value="${esc(name)}" aria-describedby="name-hint">
<small id="name-hint">Shown on your reviews and to apps you use. A pen name is fine.</small>
${email(address)}<small>Only for signing in. Nobody sees it.</small>
${newPassword(cfg)}
${check('count', cfg.stats.count_by_default, 'Count my reading in each novel\'s totals, like "1,240 readers". Never anything about me.')}
<div class="row"><button type="submit">Create account</button></div></form>
<p class="hint">We keep your Library and your writing desk here so all your devices have them. Only you can see them, in apps you allow.</p>
<p>Already have an account? <a href="/signin${ask(request)}">Sign in</a></p>`, { plain: true });
}

const COPY_SCRIPT = `const b=document.getElementById('copy');if(navigator.clipboard){b.hidden=false;b.onclick=()=>navigator.clipboard.writeText(document.getElementById('code').textContent).then(()=>{b.textContent='Copied'})}`;
const COPY_SCRIPT_HASH = `sha256-${sha256(COPY_SCRIPT).toString('base64')}`;

function recoveryCode(cfg, { user, csrf, code }) {
  return layout(cfg, 'Your recovery code', `<h1>Keep this recovery code</h1>
<p>It's how you get back in if you forget your password. Write it down or put it in your password manager: we won't show it again.</p>
<p class="code" id="code">${esc(code)}</p>
<form method="post" action="/account/recovery/kept">${hidden('csrf', csrf)}<div class="row"><button type="submit">I've kept it</button><button type="button" class="plain" id="copy" hidden>Copy</button></div></form>
<script>${COPY_SCRIPT}</script>`, { user, plain: true });
}

function forgot(cfg, { csrf, email: address, error, request, canEmail }) {
  return layout(cfg, 'Forgot your password', `<h1>Get back in</h1>${errorBox(error)}
<form method="post" action="/forgot">${hidden('csrf', csrf)}${hidden('request', request)}${email(address)}
<label for="code">Recovery code</label><input id="code" name="code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" required maxlength="60" aria-describedby="code-hint"><small id="code-hint">The 20 letters and digits you kept.</small>
${newPassword(cfg, 'password', 'New password')}
<div class="row"><button type="submit">Set new password</button></div></form>
<p class="hint">Every browser and app will have to sign in again.</p>
<h2>No recovery code?</h2>${canEmail
    ? `<p>We can email you a link instead.</p><form method="post" action="/forgot/email">${hidden('csrf', csrf)}<label for="email2">Email</label><input id="email2" name="email" type="email" autocomplete="email" autocapitalize="none" required maxlength="254" value="${esc(address || '')}"><div class="row"><button type="submit" class="plain">Email me a link</button></div></form>`
    : `<p>Then nobody can open the account, us included. Apps where you're still signed in keep working, so save your things from there.${cfg.contact ? ` Questions: <a href="mailto:${esc(cfg.contact)}">${esc(cfg.contact)}</a>.` : ''}</p>`}`);
}

function reset(cfg, { csrf, token, error }) {
  return layout(cfg, 'Set a new password', `<h1>Set a new password</h1>${errorBox(error)}
<form method="post" action="/reset">${hidden('csrf', csrf)}${hidden('t', token)}${newPassword(cfg, 'password', 'New password')}
<div class="row"><button type="submit">Set new password</button></div></form>
<p class="hint">Every browser and app will have to sign in again.</p>`, { plain: true });
}

// ---------- allowing an app ----------

const SCOPE_WORDS = {
  profile: 'See your name and picture',
  'openserial:library': 'Keep your Library in sync: what you follow, your place, bookmarks, highlights and notes',
  'openserial:reviews': 'Post, edit and delete reviews in your name',
  'openserial:desk': 'Save your writing desk, drafts included',
  'openserial:publish': 'Put your novels online at your address',
};

function consent(cfg, { user, csrf, request, app, scopes, privateRequested, privateAllowed, returnTo }) {
  const host = (() => { try { const u = new URL(app.client_id); return u.host; } catch { return ''; } })();
  const back = (() => { try { const u = new URL(returnTo); return /^https?:$/.test(u.protocol) ? u.host : 'the app'; } catch { return 'the app'; } })();
  const items = scopes.filter((s) => SCOPE_WORDS[s]).map((s) => `<li>${esc(SCOPE_WORDS[s])}</li>`).join('');
  const privateBlock = !privateRequested ? '' : privateAllowed
    ? check('private', true, '<strong>Also sync personal links to chapters you bought.</strong> Anyone with one of these links can read what you paid for, so only allow apps you trust.')
    : '<p class="muted">It also asked for your personal links to chapters you bought. You\'ve turned that off in your account, so it won\'t get them.</p>';
  return layout(cfg, 'Allow access', `<h1>${esc(app.name)} wants to use your ${esc(accountAt(cfg))}</h1>
<p>You're signed in as <strong>${esc(user.name)}</strong>. The app, at ${esc(host)}, will be able to:</p><ul>${items || '<li>Know it\'s you</li>'}</ul>
<form method="post" action="/authorize/decision">${hidden('csrf', csrf)}${hidden('request', request)}${privateBlock}
<div class="row"><button type="submit" name="decision" value="allow">Allow</button><button type="submit" name="decision" value="deny" class="plain">Cancel</button></div></form>
<p class="hint">Then you go back to ${esc(back)}. You can remove the app in your account at any time.</p>`, { user, plain: true });
}

// ---------- the account ----------

const APP_WORDS = {
  'openserial:library-private': 'has your personal links', 'openserial:reviews': 'can post reviews',
  'openserial:desk': 'opens your writing desk', 'openserial:publish': 'can put novels online',
};

function account(cfg, { user, csrf, apps, used, address, message: text, error }) {
  const token = hidden('csrf', csrf);
  const appList = apps.length
    ? `<ul class="apps">${apps.map((a) => `<li><span><strong>${esc(a.client_name)}</strong><small>${[esc(new URL(a.client_id).host), `since ${esc(day(a.created))}`, ...a.scope.filter((s) => APP_WORDS[s]).map((s) => APP_WORDS[s])].join(' · ')}</small></span>
<form method="post" action="/account/apps/revoke">${token}${hidden('grant', a.id)}<button type="submit" class="plain" aria-label="Remove ${esc(a.client_name)}">Remove</button></form></li>`).join('')}</ul>`
    : '<p>None yet. Choose this account in a reading or writing app.</p>';
  return layout(cfg, 'Your account', `<h1>${esc(user.name)}</h1>${text ? `<p class="done" role="status">${esc(text)}</p>` : ''}${errorBox(error)}
<h2>Your writing</h2><p>${address ? `Online at ${link(address)}, for everyone to read.` : 'Nothing of yours is online.'} Your writing desk is private.</p><p class="muted">${esc(size(used))} of ${esc(size(cfg.space.total_bytes))} used</p>
<h2>Apps</h2>${appList}
<h2>Profile</h2><p class="muted">Shown on your reviews and to your apps.</p><form method="post" action="/account/profile">${token}
<label for="name">Name</label><input id="name" name="name" type="text" required maxlength="100" value="${esc(user.name)}">
<label for="picture">Picture link <span class="muted">(optional)</span></label><input id="picture" name="picture" type="url" maxlength="500" placeholder="https://" value="${esc(user.picture || '')}">
<div class="row"><button type="submit" class="plain">Save profile</button></div></form>
<h2>Privacy</h2><form method="post" action="/account/settings">${token}
${check('sync_private', user.settings.sync_private, 'Sync my personal links to chapters I bought. If you turn this off, the copies here are deleted.')}
${check('count', user.settings.count_in_stats, 'Count my reading in each novel\'s totals. Never anything about me.')}
<div class="row"><button type="submit" class="plain">Save privacy</button></div></form>
<h2>Password</h2>
<details><summary>Change password</summary><form method="post" action="/account/password">${token}${oldPassword('old', 'Password now')}${newPassword(cfg, 'new_password', 'New password')}<div class="row"><button type="submit" class="plain">Change password</button></div></form></details>
<details><summary>${user.recovery ? 'Make a new recovery code' : 'Get a recovery code'}</summary><form method="post" action="/account/recovery">${token}<p>It gets you back in if you forget your password.${user.recovery ? ` The one you got on ${esc(day(user.recovery.made))} stops working.` : ''}</p>${oldPassword('for-code')}<div class="row"><button type="submit" class="plain">${user.recovery ? 'Make a new code' : 'Get a code'}</button></div></form></details>
<h2>Your data</h2><p>Everything we keep, to take with you.</p>${downloads(csrf)}
<p class="hint">The reading file holds your personal links. Keep it as safe as a password.</p>
<div class="row"><form method="post" action="/signout">${token}<button type="submit">Sign out</button></form><a href="/account/delete">Delete my account</a></div>`, { user, plain: true });
}

const downloads = (csrf) => `<div class="row"><form method="post" action="/account/export">${hidden('csrf', csrf)}<button type="submit" class="plain">Download my reading</button></form>
<form method="post" action="/account/export/writing">${hidden('csrf', csrf)}<button type="submit" class="plain">Download my writing</button></form></div>`;

function deletePage(cfg, { user, csrf, error, address }) {
  return layout(cfg, 'Delete your account', `<h1>Delete your account</h1>${errorBox(error)}
<p>First, download your data. You can bring it to another app or account service.</p>${downloads(csrf)}
<h2>Then delete everything</h2><p>Your account, Library, reviews and writing desk go at once, for good.${address ? ` Your novels at ${link(address)} go offline, and nobody can use that address again.` : ''}</p>
<form method="post" action="/account/delete">${hidden('csrf', csrf)}${oldPassword()}
<label class="check"><input type="checkbox" name="confirm" value="1" required><span>I have my data, or I don't need it.</span></label>
<div class="row"><button type="submit" class="danger">Delete everything</button><a href="/account">Keep my account</a></div></form>`, { user });
}

// ---------- problems with a story ----------

function report(cfg, { form, error, csrf }) {
  const kind = (value, words) => `<label class="check"><input type="radio" name="kind" value="${value}"${form.kind === value ? ' checked' : ''}><span>${words}</span></label>`;
  const area = (name, label, hint = '') => `<label for="${name}">${label}</label><textarea id="${name}" name="${name}" maxlength="5000">${esc(form[name] || '')}</textarea>${hint ? `<small>${hint}</small>` : ''}`;
  return layout(cfg, 'Report a story', `<h1>Report a story</h1>${errorBox(error)}
<form method="post" action="/report">${hidden('csrf', csrf)}
<label for="url">The story's address</label><input id="url" name="url" type="url" maxlength="2000" autocapitalize="none" placeholder="${esc(cfg.issuer)}/@…" value="${esc(form.url || '')}">
<fieldset><legend>What's wrong?</legend>${kind('copied', 'It was copied from me, or from someone I act for')}${kind('illegal', 'It breaks the law')}${kind('other', 'Something else')}</fieldset>
<div class="copied">${area('work', 'The original', 'Its title, and where it can be found.')}</div>
${area('about', 'What happened', 'If it\'s only one part, say which chapter or picture.')}
<label for="name">Your full name</label><input id="name" name="name" type="text" autocomplete="name" maxlength="200" value="${esc(form.name || '')}">
<label for="email">Your email</label><input id="email" name="email" type="email" autocomplete="email" autocapitalize="none" maxlength="254" value="${esc(form.email || '')}">
<div class="copied"><label for="contact">Phone or postal address <span class="muted">(optional)</span></label><input id="contact" name="contact" type="text" maxlength="500" value="${esc(form.contact || '')}">
${check('good_faith', form.good_faith, 'I believe in good faith that this use isn\'t allowed by the owner, their agent or the law.')}
${check('accurate', form.accurate, 'What I\'ve written is accurate. Under penalty of perjury, I own the original or may act for its owner. My name above is my signature.')}</div>
<div class="row"><button type="submit">Send report</button></div></form>
<p class="hint">Only the people who run ${esc(cfg.name)} read this. They may show it to the author, who can answer.</p>`, { plain: true });
}

const reportDone = (cfg, { id, email: address }) => layout(cfg, 'Report sent', `<h1>Report sent</h1><p>Your reference is <strong>${esc(id)}</strong>. We'll read it and answer at ${esc(address)}.</p>`, { plain: true });

function message(cfg, title, text, { user, link: to = ['/', 'Home'] } = {}) {
  return layout(cfg, title, `<h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="${esc(to[0])}">${esc(to[1])}</a></p>`, { user, plain: true });
}

module.exports = { esc, CSS, COPY_SCRIPT_HASH, accountAt, home, about, signin, signup, recoveryCode, forgot, reset, consent, account, deletePage, report, reportDone, message };
