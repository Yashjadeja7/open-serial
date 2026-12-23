'use strict';
// Sending a plain-text email through Resend's HTTPS address (https://resend.com/docs), if the provider
// has a key for it. Used for the "forgot your password" link and to tell the owner about reports.
function makeMail(cfg, { fetch = globalThis.fetch } = {}) {
  if (!cfg.email) return null;
  return async ({ to, subject, text, replyTo }) => {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.email.resend_key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: cfg.email.from, to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`email was not sent (${res.status}): ${(await res.text().catch(() => '')).slice(0, 300)}`);
  };
}

module.exports = { makeMail };
