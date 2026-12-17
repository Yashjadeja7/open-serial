// What a reader may open (monetization §2–§3, §5, §8).
//
// A reader's purchases and subscriptions are stored as grants. Each grant is one of:
//   kind "entry"  one locked entry, bought on its own (or given as a gift)          owned
//   kind "offer"  a copy of the offer as it was when bought: bundle, book            owned
//                 subscription, pass (with from/until)                              borrowed
//                 tip (unlocks nothing, but counts towards supporter levels)
//   kind "wait"   one entry opened free through a "free after waiting" offer        borrowed
// Grants belong to a personal link (one novel) or, for author-wide offers, to an account.
//
// Owned entries stay for good. Borrowed entries are available only while their grant lasts:
// subscriptions and passes until their end date, wait unlocks while the wait offer is still offered
// (and, if the host sets wait_keep, for that long). Refunded grants count for nothing.
import { addDuration } from './durations.mjs';

import offers from '../../tools/lib/offers.js';

const { offerUnlocks } = offers;

const T = (s) => Date.parse(s);

export const isBorrowedType = (type) => type === 'subscription' || type === 'pass' || type === 'wait';

// Is this grant in force at time `now` (ms)? `novel` is the current public novel (for wait offers).
export function grantActive(g, now, novel) {
  if (g.status !== 'active') return false;
  if (g.from && T(g.from) > now) return false;
  if (g.until && T(g.until) <= now) return false;
  if (g.kind === 'wait') {
    const offer = novel && (novel.data.offers || []).find((o) => o.id === g.offer.id && o.type === 'wait');
    if (!offer) return false; // the author stopped the wait offer: borrowed entries go (§8)
    if (novel.settings.waitKeep) {
      const end = addDuration(g.from, novel.settings.waitKeep);
      if (end !== null && end <= now) return false;
    }
  }
  return true;
}

// Has this locked entry become free for everyone (its free_on date has passed)?
export const turnedFree = (entry, now) => Boolean(entry.free_on && T(entry.free_on) <= now);

// What `grants` open in `novel` at time `now`:
//   Map(entry id -> { owned, includes: Set('text' | 'audio'), grants: [grant ids] })
// Only locked entries of the public copy are listed. Entries that turned free are open to everyone.
export function accessibleEntries(novel, grants, now) {
  const out = new Map();
  const give = (entry, g, owned, includes) => {
    const cur = out.get(entry.id) || { owned: false, includes: new Set(), grants: [] };
    cur.owned = cur.owned || owned;
    for (const i of includes) cur.includes.add(i);
    if (g) cur.grants.push(g.id);
    out.set(entry.id, cur);
  };
  const active = grants.filter((g) => grantActive(g, now, novel));
  for (const entry of novel.entries) {
    if (entry.access !== 'locked') continue;
    if (turnedFree(entry, now)) {
      give(entry, null, false, ['text']);
      continue;
    }
    for (const g of active) {
      if (g.kind === 'entry' && g.entry === entry.id) give(entry, g, true, g.includes || ['text']);
      else if (g.kind === 'wait' && g.entry === entry.id && offerUnlocks(g.offer, entry)) give(entry, g, false, g.offer.includes || ['text']);
      else if (g.kind === 'offer' && offerUnlocks(g.offer, entry)) give(entry, g, !isBorrowedType(g.offer.type), g.offer.includes || ['text']);
    }
  }
  return out;
}

// When can this account next use a wait offer? (null = now)
export function waitNext(grants, offer, now) {
  const last = grants
    .filter((g) => g.kind === 'wait' && g.offer.id === offer.id && g.status !== 'void')
    .reduce((t, g) => Math.max(t, T(g.from)), -Infinity);
  if (last === -Infinity) return null;
  const next = addDuration(last, offer.interval);
  return next !== null && next > now ? next : null;
}

// Supporter level (§5). The host decides how levels are earned; here, by conditions in the
// configuration, checked against this reader's paid purchases ({ id, at }) and grants:
//   paid          any paid purchase or tip
//   subscriber    an active subscription
//   tier:N        an active subscription of tier N or higher (an offer without a tier counts as every tier)
//   book          owns a whole book
//   sales:N       N or more paid purchases
export function supporterLevel(levels, { paid, grants, now }) {
  const subs = grants.filter((g) => g.kind === 'offer' && g.offer.type === 'subscription' && grantActive(g, now, null));
  const tests = {
    paid: () => paid.length > 0,
    subscriber: () => subs.length > 0,
    book: () => grants.some((g) => g.kind === 'offer' && g.offer.type === 'book' && g.status === 'active'),
  };
  let best = null;
  for (const l of levels) {
    let ok;
    if (tests[l.when]) ok = tests[l.when]();
    else if (l.when.startsWith('tier:')) ok = subs.some((g) => g.offer.tier === undefined || g.offer.tier >= Number(l.when.slice(5)));
    else if (l.when.startsWith('sales:')) ok = paid.length >= Number(l.when.slice(6));
    if (ok && (!best || l.level >= best.level)) best = l;
  }
  const since = paid.reduce((t, s) => (!t || T(s.at) < T(t) ? s.at : t), null);
  return best ? { level: best.level, label: best.label, since } : since ? { since } : null;
}
