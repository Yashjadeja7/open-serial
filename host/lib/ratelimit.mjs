// Rate limits: how many times something may happen per time window, per key (a network address,
// an account, an email). Counted in the store, so they hold across serverless function copies.
//
// Keys are stored scrambled with a secret that is new every day (UTC) and forgotten the day after.
// Without one, anybody with a copy of the data could try all four billion IPv4 addresses until they
// match. It is mixed with the host's own secret, which isn't in the data when it's set outside it.
import { HttpError } from './http.mjs';
import { hmac, randomSecret } from './secure.mjs';

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export class RateLimiter {
  constructor({ store, hostSecret, now = () => Date.now() }) {
    this.store = store;
    this.hostSecret = hostSecret;
    this.now = now;
    this.secret = { day: null, value: null };
  }

  // The secret of the day a window begins in, shared by every copy of the host through the store.
  async secretOf(day) {
    if (this.secret.day !== day) {
      await this.store.put(`rlday:${day}`, randomSecret(32), { ifAbsent: true, ttlMs: 2 * DAY });
      this.secret = { day, value: hmac(this.hostSecret, `rate limits:${await this.store.get(`rlday:${day}`)}`) };
    }
    return this.secret.value;
  }

  // Count one more for `key` in fixed windows of `windowMs`. Throws 429 with Retry-After when over `max`.
  async check(name, key, max, windowMs, message = 'Too many requests. Please wait a little and try again.') {
    const t = this.now();
    const window = Math.floor(t / windowMs);
    const secret = await this.secretOf(Math.floor((window * windowMs) / DAY));
    const count = await this.store.incr(`rl:${name}:${hmac(secret, key).slice(0, 24)}:${window}`, 1, { ttlMs: windowMs + 1000 });
    if (count > max) {
      const err = new HttpError(429, 'rate_limited', message);
      err.retryAfter = Math.max(1, Math.ceil(((window + 1) * windowMs - t) / 1000));
      throw err;
    }
  }
}
