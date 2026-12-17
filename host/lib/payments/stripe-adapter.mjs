// WARNING: UNTESTED SKELETON. Not used unless the configuration says "adapter": "stripe".
//
// A sketch of a Stripe adapter using Stripe Checkout and Connect (split payments: the money goes to
// the author's connected account, and the host's fee is taken as an "application fee"). It has
// never been run against Stripe. Before using it for real money, a developer must: create the
// connected account, test every path in Stripe's test mode, handle disputes, and check the current
// Stripe API documentation (field names change over time).
//
// Configuration (secrets come from environment variables, never from the configuration file):
//   "payments": { "adapter": "stripe", "stripe": {
//       "secret_key_env": "STRIPE_SECRET_KEY",          // name of the variable holding sk_live_… / sk_test_…
//       "webhook_secret_env": "STRIPE_WEBHOOK_SECRET",  // whsec_…, for checking webhook signatures
//       "connected_account": "acct_…"                   // the author's Stripe account (payouts go there)
//   } }
import crypto from 'node:crypto';

const API = 'https://api.stripe.com/v1';

function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export function createStripeAdapter(options = {}, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const key = () => {
    const k = env[options.secret_key_env || 'STRIPE_SECRET_KEY'];
    if (!k) throw new Error('Stripe secret key is not set');
    return k;
  };
  const call = async (method, path, body) => {
    const res = await fetchImpl(API + path, {
      method,
      headers: { Authorization: `Bearer ${key()}`, ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
      body: body ? form(body).toString() : undefined,
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`Stripe: ${(json.error && json.error.message) || res.status}`);
    return json;
  };

  return {
    name: 'stripe',
    live: true,
    untested: true,

    async createCheckout({ sale, description, returnUrl, cancelUrl }) {
      const session = await call('POST', '/checkout/sessions', {
        mode: 'payment',
        success_url: returnUrl,
        cancel_url: cancelUrl,
        client_reference_id: sale.id,
        metadata: { sale: sale.id },
        line_items: { 0: { quantity: 1, price_data: { currency: sale.currency.toLowerCase(), unit_amount: sale.amount, product_data: { name: description } } } },
        payment_intent_data: options.connected_account
          ? { application_fee_amount: sale.platform_fee, transfer_data: { destination: options.connected_account }, metadata: { sale: sale.id } }
          : { metadata: { sale: sale.id } },
      });
      return { checkoutId: session.id, redirectUrl: session.url };
    },

    async confirm({ sale }) {
      const session = await call('GET', `/checkout/sessions/${encodeURIComponent(sale.checkout_id)}`);
      if (session.payment_status === 'paid') return { status: 'paid', paymentId: session.payment_intent };
      if (session.status === 'expired') return { status: 'failed', reason: 'The checkout expired.' };
      return { status: 'pending' };
    },

    async refund({ sale }) {
      const r = await call('POST', '/refunds', { payment_intent: sale.payment_id, ...(options.connected_account ? { reverse_transfer: true, refund_application_fee: true } : {}) });
      return { refundId: r.id };
    },

    // Stripe-Signature: t=<time>,v1=<hex HMAC-SHA256 of "<time>.<body>">, within 5 minutes.
    async verifyWebhook({ headers, rawBody }) {
      const secret = env[options.webhook_secret_env || 'STRIPE_WEBHOOK_SECRET'];
      if (!secret) throw new Error('Stripe webhook secret is not set');
      const parts = Object.fromEntries(String(headers['stripe-signature'] || '').split(',').map((p) => p.split('=')));
      const t = Number(parts.t);
      if (!t || Math.abs(Date.now() / 1000 - t) > 300) throw new Error('stale or missing timestamp');
      const want = crypto.createHmac('sha256', secret).update(`${t}.${rawBody.toString('utf8')}`).digest('hex');
      const got = Buffer.from(String(parts.v1 || ''), 'hex');
      if (got.length !== 32 || !crypto.timingSafeEqual(got, Buffer.from(want, 'hex'))) throw new Error('bad signature');
      const event = JSON.parse(rawBody.toString('utf8'));
      const obj = event.data && event.data.object;
      if (event.type === 'checkout.session.completed' && obj.payment_status === 'paid') return { type: 'paid', checkoutId: obj.id, paymentId: obj.payment_intent };
      if (event.type === 'checkout.session.expired') return { type: 'failed', checkoutId: obj.id };
      if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') return { type: 'refunded', paymentId: obj.payment_intent };
      return { type: 'ignored' };
    },
  };
}
