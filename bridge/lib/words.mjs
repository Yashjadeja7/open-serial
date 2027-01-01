// What people on Mastodon see: the novel's profile and its posts, as ActivityPub objects.
import { createRequire } from 'node:module';

const { shareLink } = createRequire(import.meta.url)('../../tools/lib/share.js');

export const PUBLIC = 'https://www.w3.org/ns/activitystreams#Public';
const CONTEXT = ['https://www.w3.org/ns/activitystreams', 'https://w3id.org/security/v1', { sensitive: 'as:sensitive', toot: 'http://joinmastodon.org/ns#', discoverable: 'toot:discoverable', indexable: 'toot:indexable', schema: 'http://schema.org#', PropertyValue: 'schema:PropertyValue', value: 'schema:value' }];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const cut = (s, max) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '')}…`; };
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const typeOf = (url) => TYPES[(/\.([a-z]+)$/i.exec(new URL(url).pathname) || [])[1]?.toLowerCase()] || null; // no SVG: Mastodon doesn't show it

// An account's address has a number of its own, not the name: other servers never forget an account that was deleted, so
// a novel that is switched off and on again comes back as a new one with the same name.
export const addresses = (base, { id, name }) => {
  const actor = `${base}novels/${id}`;
  return { actor, inbox: `${actor}/inbox`, outbox: `${actor}/outbox`, followers: `${actor}/followers`, key: `${actor}#main-key`, page: `${base}@${name}`, post: (post) => `${actor}/posts/${post}` };
};
export const handleOf = (base, name) => `@${name}@${new URL(base).host}`;

// What a novel file says about itself, in the few words the bridge keeps.
export function profileOf(n) {
  const { item, novel, address } = n;
  const page = (() => { try { const u = new URL(novel.page, address); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; } })();
  return {
    title: item.title, by: (item.authors || []).join(', ') || null, summary: cut(item.summary, 1200) || null, cover: item.cover && typeOf(item.cover) ? item.cover : null,
    alt: cut(novel.cover_alt, 1000) || null, language: item.language || 'en', page, address,
    adult: !['all', 'teen'].includes(item.rating || 'all'), warnings: item.warnings || [],
  };
}

export function actorOf(base, record) {
  const at = addresses(base, record);
  const p = record.profile;
  const link = p.page || p.address;
  return {
    '@context': CONTEXT, id: at.actor, type: 'Service', preferredUsername: record.name, name: p.title,
    summary: `${p.summary ? `<p>${esc(p.summary)}</p>` : ''}<p>A web novel${p.by ? ` by ${esc(p.by)}` : ''}. You get a short post when a chapter comes out. Nobody reads replies here.</p>`,
    url: at.page, inbox: at.inbox, outbox: at.outbox, followers: at.followers, endpoints: { sharedInbox: `${base}inbox` },
    manuallyApprovesFollowers: false, discoverable: true, indexable: true, published: record.since,
    attachment: [{ type: 'PropertyValue', name: 'Read it', value: `<a href="${esc(link)}" rel="me nofollow noopener" target="_blank">${esc(link.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>` }],
    ...(p.cover ? { icon: { type: 'Image', mediaType: typeOf(p.cover), url: p.cover } } : {}),
    publicKey: { id: at.key, owner: at.actor, publicKeyPem: record.keys.publicKey },
  };
}

// "Chapter 12: The Drowned Bell", without saying anything twice.
export function nameOf(e) {
  const title = cut(e.title, 200);
  const label = e.label ? cut(e.label, 50) : Number.isFinite(e.number) && (e.type || 'chapter') === 'chapter' ? `Chapter ${e.number}` : null;
  if (!label || !title) return title || label || 'A new chapter';
  // Only a real number: anybody's file is read here, and a text would be run as a pattern.
  const said = Number.isFinite(e.number) && new RegExp(`(^|\\D)${String(e.number).replace(/[.+]/g, '\\$&')}(\\D|$)`).test(title);
  return said || title.toLowerCase().startsWith(label.toLowerCase()) ? title : `${label}: ${title}`;
}

// The author's own page, at that chapter (readers 10.1). A novel without a page opens in the reader app.
export function linkTo(profile, entry, reader) {
  if (profile.page) return shareLink({ page: profile.page }, entry ? { entry: entry.id } : {});
  return `${reader}#/${entry ? 'read' : 'novel'}?a=${encodeURIComponent(profile.address)}${entry ? `&e=${encodeURIComponent(entry.id)}` : ''}`;
}

const day = (iso, language) => { try { return new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(iso)); } catch { return String(iso).slice(0, 10); } };

// One post. entries: the new chapter, or, when there are many at once, all of them in one post.
// Only the title and the teaser are used, never a chapter's text: this service doesn't even load it.
export function noteOf(base, record, { id, entries, reader, at }) {
  const here = addresses(base, record);
  const p = record.profile;
  const one = entries.length === 1 ? entries[0] : null;
  const link = linkTo(p, one || entries[0], reader);
  const said = one
    ? [nameOf(one), one.summary ? cut(one.summary, 300) : null, one.access !== 'free' ? (one.free_on ? `For supporters now, for everybody on ${day(one.free_on, 'en-GB')}.` : 'For readers who buy it or support the author.') : null]
    : [`${entries.length} new chapters, from “${nameOf(entries[0])}” to “${nameOf(entries.at(-1))}”.`];
  const content = `${said.filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join('')}<p><a href="${esc(link)}" rel="nofollow noopener" target="_blank">${esc(link.replace(/^https?:\/\//, '').slice(0, 60))}</a></p>`;
  const warnings = [...new Set([...p.warnings, ...entries.flatMap((e) => (Array.isArray(e.warnings) ? e.warnings : []))])].filter((w) => typeof w === 'string').map((w) => cut(w.replace(/[-_]/g, ' '), 50)).slice(0, 12);
  const behind = [p.adult ? 'For adults' : null, warnings.length ? warnings.join(', ') : null].filter(Boolean).join(': ');
  return {
    id: here.post(id), type: 'Note', attributedTo: here.actor, published: at, url: link, to: [PUBLIC], cc: [here.followers],
    content, contentMap: { [p.language]: content }, summary: behind || null, sensitive: Boolean(behind),
    ...(p.cover ? { attachment: [{ type: 'Image', mediaType: typeOf(p.cover), url: p.cover, name: p.alt || `The cover of “${p.title}”` }] } : {}),
  };
}

// The messages that carry these things around.
export const message = (base, record, type, object, { id, at, to = [PUBLIC], cc = [addresses(base, record).followers] }) => ({ '@context': CONTEXT, id, type, actor: addresses(base, record).actor, ...(at ? { published: at } : {}), to, cc, object });
export const withContext = (o) => ({ '@context': CONTEXT, ...o });
