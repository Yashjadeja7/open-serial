// Time spans from the novel file: ISO 8601 durations (P1D, PT23H, P1M) and subscription periods.
// Months and years are calendar months and years (31 Jan + 1 month = 28/29 Feb, never 3 Mar).

const DURATION = /^P(?!$)(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?)?$/;

export function parseDuration(text) {
  const m = DURATION.exec(String(text || ''));
  if (!m) return null;
  const [, y, mo, w, d, h, mi] = m.map((x) => (x === undefined ? 0 : Number(x)));
  return { years: y, months: mo, weeks: w, days: d, hours: h, minutes: mi };
}

function addMonths(date, months) {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

// time (ms or ISO) + duration -> ms. Returns null for a duration the host doesn't understand.
export function addDuration(time, duration) {
  const p = typeof duration === 'string' ? parseDuration(duration) : duration;
  if (!p) return null;
  let d = new Date(typeof time === 'number' ? time : Date.parse(time));
  d = addMonths(d, p.years * 12 + p.months);
  return d.getTime() + (((p.weeks * 7 + p.days) * 24 + p.hours) * 60 + p.minutes) * 60000;
}

const PERIODS = { week: { weeks: 1 }, month: { months: 1 }, year: { years: 1 } };

// One subscription period after `time`. Unknown periods give null (monetization 2.1.6: never sold).
export function addPeriod(time, period) {
  const p = PERIODS[period];
  return p ? addDuration(time, { years: 0, months: 0, weeks: 0, days: 0, hours: 0, minutes: 0, ...p }) : null;
}

export const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
