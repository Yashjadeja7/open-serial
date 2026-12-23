'use strict';
// Keeps clubs in memory and, when given a file, on disk: for one long-lived server and for tests.
// The same methods as store-sql.js; both pass the same tests.
const fs = require('fs');
const path = require('path');

function memoryStore({ file = null } = {}) {
  let db = { clubs: {}, novels: {}, listings: {}, hits: {}, reports: [], seals: {} };
  if (file && fs.existsSync(file)) db = { ...db, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  const save = () => {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.new`, JSON.stringify(db));
    fs.renameSync(`${file}.new`, file);
  };
  const copy = (v) => (v ? structuredClone(v) : null);
  const of = (code) => (db.listings[code] = db.listings[code] || {});
  return {
    async createClub(club) { if (db.clubs[club.code]) return false; db.clubs[club.code] = copy(club); save(); return true; },
    async club(code) { return copy(db.clubs[code]); },
    async updateClub(code, patch) { Object.assign(db.clubs[code], patch); save(); return copy(db.clubs[code]); },
    async deleteClub(code) { delete db.clubs[code]; delete db.listings[code]; db.reports = db.reports.filter((r) => r.box !== code); save(); },
    async novel(address) { return copy(db.novels[address]); },
    async saveNovel(row) { db.novels[row.address] = copy(row); save(); },
    async failed(address, at = new Date().toISOString()) { if (db.novels[address]) db.novels[address].checked = at; save(); },
    async dropNovel(address) { delete db.novels[address]; delete db.seals[address]; for (const l of Object.values(db.listings)) delete l[address]; save(); },
    async clubsWith(address) { return Object.keys(db.listings).filter((c) => db.listings[c][address]); },
    async listing(code, address) { return copy(of(code)[address]); },
    async setListing(code, address, state, added, why = null) { const l = of(code)[address]; of(code)[address] = { state, added: l ? l.added : added, why, reports: 0 }; save(); },
    async report(code, address) { if (of(code)[address]) of(code)[address].reports++; save(); },
    // What people wrote. box: a club's code, or '' for whoever runs the service.
    async addReport(box, r, keep) {
      const mine = db.reports.filter((x) => x.box === box && x.address === r.address);
      const old = new Set(mine.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(keep - 1));
      db.reports = [...db.reports.filter((x) => !old.has(x)), { box, address: r.address, reason: r.reason, note: r.note, original: r.original, contact: r.contact, at: r.at }];
      save();
    },
    async reports(box, limit = 1000) { return copy(db.reports.filter((r) => r.box === box).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit).map(({ box: _, ...r }) => r)); },
    async clearReports(box, address) { db.reports = db.reports.filter((r) => r.box !== box || r.address !== address); save(); },
    // The seal now at an address, when it isn't the one we know: { key, item }.
    async newSeal(address) { return copy(db.seals[address]); },
    async setNewSeal(address, seal) { if (seal) db.seals[address] = copy(seal); else delete db.seals[address]; save(); },
    async removeListing(code, address) { delete of(code)[address]; save(); },
    async listed(code, limit = 5000) {
      const time = (n) => n.item.updated || '';
      return Object.entries(of(code)).filter(([a]) => db.novels[a]).map(([address, l]) => copy({ address, ...l, ...db.novels[address] })).sort((a, b) => (time(a) < time(b) ? 1 : -1)).slice(0, limit);
    },
    async stale(before, limit, code = null) {
      const wanted = new Set((code ? [code] : Object.keys(db.listings)).flatMap((c) => Object.keys(of(c))));
      return Object.values(db.novels).filter((n) => wanted.has(n.address) && n.checked < before).sort((a, b) => (a.checked < b.checked ? -1 : 1)).slice(0, limit).map((n) => n.address);
    },
    async hit(key, seconds) {
      const at = Date.now();
      const h = db.hits[key];
      db.hits[key] = h && h.until > at ? { n: h.n + 1, until: h.until } : { n: 1, until: at + seconds * 1000 };
      return db.hits[key].n;
    },
    async tidy(reportsBefore = '') { for (const [k, h] of Object.entries(db.hits)) if (h.until < Date.now()) delete db.hits[k]; db.reports = db.reports.filter((r) => r.at >= reportsBefore); save(); },
  };
}

module.exports = { memoryStore };
