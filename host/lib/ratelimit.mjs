// Rate limits: how many times something may happen per time window, per key (a network address,
// an account, an email). Counted in the store, so they hold across serverless function copies.
import { HttpError } from './http.mjs';
import { sha256 } from './secure.mjs';

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export class RateLimiter {
  constructor({ store, now = () => Date.now() }) {
    this.store = store;
    this.now = now;
  }

  // Count one more for `key` in fixed windows of `windowMs`. Throws 429 with Retry-After when over `max`.
  async check(name, key, max, windowMs, message = 'Too many requests. Please wait a little and try again.') {
    const t = this.now();
    const window = Math.floor(t / windowMs);
    const count = await this.store.incr(`rl:${name}:${sha256(key).slice(0, 24)}:${window}`, 1, { ttlMs: windowMs + 1000 });
    if (count > max) {
      const err = new HttpError(429, 'rate_limited', message);
      err.retryAfter = Math.max(1, Math.ceil(((window + 1) * windowMs - t) / 1000));
      throw err;
    }
  }
}
