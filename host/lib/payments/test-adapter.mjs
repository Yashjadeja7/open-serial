// The test payment adapter: pretend money, for trying the host and for automated tests.
// Its card form is served by the host itself and clearly says "test mode, no real money".
//
//   4242 4242 4242 4242   paid
//   4000 0000 0000 0002   declined
//   anything else         declined ("not a test card")
//
// Webhooks: a JSON body signed with HMAC-SHA256 in the X-Test-Signature header, using the
// adapter's `webhook_secret` (configuration payments.test.webhook_secret). Used only by tests.
import { hmac, randomSecret, safeEqual } from '../secure.mjs';

export const TEST_CARDS = { paid: '4242424242424242', declined: '4000000000000002' };

export function createTestAdapter(options = {}) {
  const webhookSecret = options.webhook_secret || null;
  const feePercent = Number(options.fee_percent || 0);
  return {
    name: 'test',
    live: false,

    // The "checkout page" is the host's own return page, which shows the pretend card form
    // while the sale is unpaid.
    async createCheckout({ returnUrl }) {
      return { checkoutId: `test_cs_${randomSecret(12)}`, redirectUrl: returnUrl };
    },

    async confirm({ sale, params = {} }) {
      if (sale.status === 'paid') return { status: 'paid', paymentId: sale.payment_id };
      if (!('card' in params)) return { status: 'pending' };
      const card = String(params.card || '').replace(/[\s-]/g, '');
      if (card === TEST_CARDS.paid) {
        const fee = feePercent ? Math.round((sale.amount * feePercent) / 100) : undefined;
        return { status: 'paid', paymentId: `test_pi_${randomSecret(12)}`, ...(fee !== undefined ? { fee } : {}) };
      }
      return { status: 'failed', reason: card === TEST_CARDS.declined ? 'The test card was declined.' : 'That is not a test card. Use 4242 4242 4242 4242.' };
    },

    async refund() {
      return { refundId: `test_re_${randomSecret(12)}` };
    },

    async verifyWebhook({ headers, rawBody }) {
      if (!webhookSecret) throw new Error('webhooks are off (no webhook_secret)');
      const sig = String(headers['x-test-signature'] || '');
      if (!safeEqual(sig, hmac(webhookSecret, rawBody.toString('utf8')))) throw new Error('bad signature');
      const event = JSON.parse(rawBody.toString('utf8'));
      return { type: event.type, checkoutId: event.checkout_id, paymentId: event.payment_id, fee: event.fee };
    },
  };
}
