// The two web pages the bridge shows itself: a novel's profile, and how all this works.
import { esc, handleOf, linkTo } from './words.mjs';

const STYLE = `body{margin:0;background:#fff;color:#111;font:1.0625rem/1.5 system-ui,sans-serif}main{max-width:36rem;margin:0 auto;padding:4rem 1.5rem}h1{font-size:clamp(2rem,8vw,3rem);line-height:1.05;letter-spacing:-.03em;margin:0 0 .5rem}h2{font-size:1.125rem;margin:2rem 0 .25rem}p{margin:.5rem 0}img{display:block;width:10rem;height:auto;margin:0 0 1.5rem}a{color:inherit}.go{display:inline-block;margin:1.5rem 0;padding:.75rem 1.5rem;background:#111;color:#fff;text-decoration:none}code{font-size:1.125rem;user-select:all;overflow-wrap:anywhere}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}.go{background:#eee;color:#111}}`;
const page = (title, body, head = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${head}<style>${STYLE}</style></head><body><main>${body}</main></body></html>`;

export function profilePage({ record, config, actor }) {
  const p = record.profile;
  return page(p.title, `${p.cover && !p.adult ? `<img src="${esc(p.cover)}" alt="${esc(p.alt || '')}" referrerpolicy="no-referrer">` : ''}<h1>${esc(p.title)}</h1>${p.by ? `<p>by ${esc(p.by)}</p>` : ''}${p.summary ? `<p>${esc(p.summary)}</p>` : ''}
<a class="go" href="${esc(linkTo(p, null, config.reader))}">Read it</a>
<h2>Follow it from Mastodon</h2><p>Search for this in your app and follow it. You get a short post when a chapter comes out.</p><p><code>${esc(handleOf(config.url, record.name))}</code></p>
<p><a href="${esc(config.url)}policy">How this works</a></p>`, `<link rel="alternate" type="application/activity+json" href="${esc(actor)}">`);
}

export const policyPage = (config) => page('How the bridge works', `<h1>How the bridge works</h1>
<p>It lets people on Mastodon, and in the apps it talks to, follow a web novel. The novels stay on their authors’ own websites.</p>
<h2>Which novels are here</h2><p>Only those whose authors switched it on in their own novel file. When they switch it off there, the account goes.</p>
<h2>What is posted</h2><p>The title, the teaser, the cover and a link, when a chapter comes out. Never a chapter’s text. Novels for adults and chapters with content warnings are behind a warning.</p>
<h2>Deleting</h2><p>When a chapter or a novel is taken down, every server that got the post is asked to delete it. Most do. Nobody can make them.</p>
<h2>What is kept about you</h2><p>If you follow a novel: the address of your profile and of your server, because the posts have to go somewhere. It’s deleted when you unfollow. Nobody can see the list, only how many there are. Likes, boosts and replies aren’t kept or read.</p>
<h2 id="reports">Something is wrong</h2><p>Report the account or the post in your own app, and send it to this server too.${config.contact ? ` Or write to <a href="${esc(config.contact)}">${esc(config.contact.replace(/^mailto:/, ''))}</a>.` : ''} A person looks at it. Servers and people who misuse this are blocked.</p>`);

export const homePage = (config) => page('A bridge to Mastodon', `<h1>A bridge to Mastodon</h1><p>Web novels made with Open Serial, to follow from Mastodon.</p><p><a href="${esc(config.url)}policy">How this works</a></p>`);
