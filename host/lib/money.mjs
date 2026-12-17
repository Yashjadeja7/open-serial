// Prices, sales, fees and revenue splits (monetization §4, §11, §12).
// Amounts are whole numbers in the smallest unit (paise, cents), as in the novel file.

import offers from '../../tools/lib/offers.js';

const { onSale } = offers;

// What a price line costs at time `now`: the sale price while the sale runs, the usual price after.
// (A sale's `until` can pass before the author republishes; the reader must never be charged a stale price.)
export function currentAmount(p, now) {
  if (p.was && p.until && !onSale(p, new Date(now).toISOString())) return p.was;
  return p.amount;
}

// The real-money ways to pay from a price list, with their amount right now. Coins need a wallet
// (monetization §10), which this host doesn't run, so coin prices are left out here.
export function moneyPrices(price, now) {
  return (price || [])
    .filter((p) => p && /^[A-Z]{3}$/.test(p.currency) && Number.isInteger(p.amount) && p.amount > 0)
    .map((p) => ({ ...p, charge: currentAmount(p, now), sale: Boolean(p.was && onSale(p, new Date(now).toISOString())) }));
}

// The price line to charge in `currency` (and `region`, if given): region match first, then a line without region.
export function priceIn(price, currency, now, region) {
  const list = moneyPrices(price, now).filter((p) => p.currency === currency);
  return (region && list.find((p) => p.region === region)) || list.find((p) => !p.region) || list[0] || null;
}

export const currenciesOf = (prices, now) => [...new Set(prices.flatMap((pr) => moneyPrices(pr, now).map((p) => p.currency)))];

// ---------- fees (§11) ----------
// config.fees: { platform: { percent, fixed: { INR: 0 } }, payment: { percent, fixed }, minimum: { INR: 1000 } }
// "platform" is the host's own fee. "payment" is the payment service's fee (an estimate shown to
// readers; the adapter can report the real one when the payment is confirmed).
const part = (amount, currency, f = {}) => Math.round((amount * (Number(f.percent) || 0)) / 100) + (Number((f.fixed || {})[currency]) || 0);

export function feeFor(amount, currency, fees = {}) {
  const platform = Math.min(amount, part(amount, currency, fees.platform));
  const payment = Math.min(amount - platform, part(amount, currency, fees.payment));
  return { gross: amount, platform, payment, fee: platform + payment, net: amount - platform - payment };
}

export const belowMinimum = (amount, currency, fees = {}) => Boolean(fees.minimum && fees.minimum[currency] && amount < fees.minimum[currency]);

// ---------- revenue sharing (§12) ----------
// splits: [{ name, role, share }] with shares adding up to 100. Each recipient gets their share of
// the net amount, rounded down; what rounding leaves over goes to the first recipient.
export function splitNet(net, splits) {
  if (!splits || !splits.length) return [];
  const out = splits.map((s) => ({ name: s.name, role: s.role || 'author', share: s.share, amount: Math.floor((net * s.share) / 100) }));
  out[0].amount += net - out.reduce((t, s) => t + s.amount, 0);
  return out;
}

export function checkSplits(splits, where) {
  if (!splits) return;
  if (!Array.isArray(splits) || !splits.length) throw new Error(`${where}: "splits" must be a list`);
  const total = splits.reduce((t, s) => t + Number(s.share), 0);
  if (splits.some((s) => !s.name || !(Number(s.share) > 0)) || Math.abs(total - 100) > 1e-9) throw new Error(`${where}: every split needs a name and a share, and the shares must add up to 100`);
}

// ---------- showing money ----------
function decimals(currency) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
}

export function formatMoney(amount, currency, locale = 'en') {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 10 ** decimals(currency));
  } catch {
    return `${amount} ${currency}`;
  }
}

// "12.50" in INR -> 1250 (for pay-what-you-want amounts typed by readers). null if not a plain amount.
export function parseAmount(text, currency) {
  const d = decimals(currency);
  const m = /^(\d{1,9})(?:\.(\d*))?$/.exec(String(text || '').trim().replace(/[\s,]/g, ''));
  if (!m) return null;
  const frac = m[2] || '';
  if (frac.length > d && /[1-9]/.test(frac.slice(d))) return null;
  const n = Number(m[1] + frac.slice(0, d).padEnd(d, '0'));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export const toMajor = (amount, currency) => (amount / 10 ** decimals(currency)).toFixed(decimals(currency));
