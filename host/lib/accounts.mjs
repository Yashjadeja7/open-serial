// Reader accounts on this host: email and password, kept simple.
//
// Accounts are optional for buying (monetization §7, steps 2-3) and needed for comments, for
// "free after waiting" and author-wide memberships (so they follow the reader), and for Restore.
// Each site has its own accounts: one author's host never learns who reads another's novels.
//
// Passwords are hashed with scrypt. Browser sessions and app tokens are random secrets of which
// only a hash is stored, with a time limit. There is no email sending: no verification mails, no
// password-reset mails. (A reader who forgets their password can still restore purchases with
// their recovery code.)
//
// Records: reader:<id>, email:<site hash>:<email hash> -> reader id, session:<hash>, token:<hash>.
import { HttpError } from './http.mjs';
import { randomSecret, sha256, hashPassword, checkPasswordOrDummy } from './secure.mjs';
import { iso } from './durations.mjs';

const EMAIL = /^[^\s@<>()",;:]{1,64}@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;
export const siteKey = (site) => sha256(site.origin).slice(0, 16);
const emailKey = (site, email) => `email:${siteKey(site)}:${sha256(String(email).trim().toLowerCase()).slice(0, 32)}`;

export class Accounts {
  constructor({ store, config, now }) {
    this.store = store;
    this.config = config;
    this.now = now;
  }

  async get(id) {
    return typeof id === 'string' && /^rd_[A-Za-z0-9_-]+$/.test(id) ? this.store.get(`reader:${id}`) : null;
  }

  async findByEmail(site, email) {
    const id = await this.store.get(emailKey(site, email));
    return id ? this.get(id) : null;
  }

  async register(site, { email, password, name }) {
    email = String(email || '').trim().toLowerCase();
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, 'invalid_email', 'Enter a valid email address.');
    if (typeof password !== 'string' || password.length < 10) throw new HttpError(400, 'weak_password', 'Choose a password of at least 10 characters.');
    if (password.length > 200) throw new HttpError(400, 'weak_password', 'That password is too long.');
    if (!name || [...name].length > 50 || /[\u0000-\u001f\u007f]/.test(name)) throw new HttpError(400, 'invalid_name', 'Choose a name of 1 to 50 characters (shown next to your comments).');
    const reader = { id: `rd_${randomSecret(12)}`, site: site.origin, email, name, password: await hashPassword(password, this.config.scryptCost), created: iso(this.now()), grants: [] };
    // Claim the email first: only one account per email, even with two sign-ups at the same moment.
    if (!(await this.store.put(emailKey(site, email), reader.id, { ifAbsent: true }))) throw new HttpError(409, 'email_taken', 'There is already an account with that email. Sign in instead.');
    await this.store.put(`reader:${reader.id}`, reader);
    return reader;
  }

  async signIn(site, email, password) {
    const reader = await this.findByEmail(site, email);
    const ok = await checkPasswordOrDummy(String(password || ''), reader && reader.password, this.config.scryptCost);
    return ok && reader.site === site.origin ? reader : null;
  }

  async updateReader(id, fn) {
    return this.store.update(`reader:${id}`, (r) => (r ? fn(r) : undefined));
  }

  // ---------- browser sessions (a cookie) ----------
  async startSession(site, readerId) {
    const token = randomSecret(32);
    await this.store.put(`session:${sha256(token)}`, { site: site.origin, reader: readerId, created: iso(this.now()) }, { ttlMs: this.config.sessionTtl * 1000 });
    return token;
  }

  async session(site, token) {
    if (!token) return null;
    const s = await this.store.get(`session:${sha256(token)}`);
    if (!s || s.site !== site.origin) return null;
    return this.get(s.reader);
  }

  async endSession(token) {
    if (token) await this.store.del(`session:${sha256(token)}`);
  }

  // ---------- host-only access tokens for apps (action=signin) ----------
  async issueToken(site, readerId, clientId) {
    const token = randomSecret(32);
    const ttl = this.config.tokenTtl;
    await this.store.put(`token:${sha256(token)}`, { site: site.origin, reader: readerId, client_id: clientId, created: iso(this.now()) }, { ttlMs: ttl * 1000 });
    return { access_token: token, token_type: 'Bearer', expires_in: ttl };
  }

  // The reader a token belongs to, only on the site that issued it (a token is valid only at this host).
  async tokenReader(site, token) {
    if (!token) return null;
    const t = await this.store.get(`token:${sha256(token)}`);
    if (!t || t.site !== site.origin) return null;
    return this.get(t.reader);
  }

  isAuthor(site, reader) {
    return Boolean(reader && (reader.is_author || site.authorEmails.includes(reader.email)));
  }
}
