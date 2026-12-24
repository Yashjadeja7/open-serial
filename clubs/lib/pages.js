'use strict';
// The three web pages the club service shows itself. The invite page goes straight on to the reader
// app; what's on it is for link previews in chats, for other apps, and for browsers that don't move on.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const spaced = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;
const STYLE = `body{margin:0;min-height:100vh;background:#fff;color:#111;font:1.0625rem/1.5 system-ui,sans-serif}main{max-width:36rem;margin:0 auto;padding:15vh 1.5rem 4rem}h1{font-size:clamp(2.25rem,9vw,3.75rem);line-height:1;letter-spacing:-.03em;margin:0 0 1rem}h2{font-size:1.125rem;margin:2rem 0 .25rem}p{margin:0 0 1rem}a{color:inherit}.go{display:inline-block;background:#ffe02e;color:#111;font-weight:700;text-decoration:none;padding:.9rem 1.5rem;border-radius:.75rem}a:focus-visible{outline:3px solid #111;outline-offset:3px}.join{background:#ffe02e}.join .go{background:#111;color:#fff}`;
const page = (title, body, { head = '', cls = '' } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${head}<style>${STYLE}</style></head><body class="${cls}"><main>${body}</main></body></html>`;

const appLink = (config, address) => `${config.reader}#/join?c=${encodeURIComponent(address)}`;

function invitePage({ club, total, items, address, link, config }) {
  const go = appLink(config, address);
  const words = `${total === 1 ? '1 story' : `${total} stories`} to read. Join with the code ${spaced(club.code)}.`;
  const cover = (items.find((i) => /^https:/.test(i.cover || '')) || {}).cover;
  const head = [
    `<link rel="alternate" type="application/vnd.openserial+json" href="${esc(address)}" title="${esc(club.name)}">`,
    `<meta http-equiv="refresh" content="0;url=${esc(go)}">`,
    `<meta name="description" content="${esc(club.about || words)}">`,
    `<meta property="og:title" content="${esc(`Join ${club.name}`)}"><meta property="og:description" content="${esc(club.about || words)}"><meta property="og:url" content="${esc(link)}">`,
    cover ? `<meta property="og:image" content="${esc(cover)}">` : '',
    '<meta name="robots" content="noindex">',
  ].join('');
  return page(club.name, `<h1>${esc(club.name)}</h1>${club.about ? `<p>${esc(club.about)}</p>` : ''}<p>${esc(words)}</p><a class="go" href="${esc(go)}">Join</a>`, { head, cls: 'join' });
}

const noClubPage = (config) => page('No club here', `<h1>No club has that code.</h1><p>Check the six numbers, or ask for the link again.</p><a class="go" href="${esc(config.reader)}#/clubs">Type a code</a>`);

const policyPage = (config) => page('How clubs work', `<h1>How clubs work</h1>
<h2>What a club is</h2><p>A list of web novels that somebody started. The novels stay on their authors’ own websites. A club only points to them.</p>
<h2>Who decides what’s in it</h2><p>The person who started it. They can check novels before they appear and take any novel off their list. A code isn’t a password: anyone who has it can see the club.</p>
<h2>What can’t be listed</h2><p>Illegal or abusive content, spam, and other people’s work published without their permission. Report a novel from its page in the app.</p>
<h2 id="reports">What happens with a report</h2><p>It goes to the owner of every club here that lists the novel, and to the person who runs this service. They look at it themselves: nothing is taken off by a machine. If it’s right, the novel comes off the list, and the person who runs this can take it off every club here.</p><p>They can’t remove it from the website it’s on. Only whoever runs that website can. A note you write is read by the club’s owner too. An email address you leave is seen only by the person who runs this service.</p>${config.contact ? `<p>To say more, or to answer a report about your own novel, <a href="${esc(config.contact)}">write to us</a>. It’s private.</p>` : ''}
<h2>Authors</h2><p>To take your novel off every club at once, turn on “Keep it out of clubs” in your writing app and publish. It’s gone within a day.</p>
<h2 id="order">Order</h2><p>Newest chapters come first. Nobody can pay for a place, and no numbers are made up.</p>
<h2>Copies</h2><p>A novel appears once in a club, however many people add it. If it moves, the club follows it. When a novel has the same title and author as one that’s already listed, or the same first chapter, it waits until the owner has looked at both. When its seal changes, it waits until the owner has checked that it’s still the same author. A date next to a novel is the day it was added here. It isn’t proof of who wrote it.</p>
<h2>What’s kept about you</h2><p>Nothing about what you read or search for. To stop abuse, visits that add or report something are counted for a short time without keeping your address. A report you write is kept until it’s dealt with, and never longer than a year.</p>`);

module.exports = { invitePage, policyPage, noClubPage, appLink, spaced };
