// Payment adapters: the one place the host talks to a payment service.
//
// An adapter is an object with:
//
//   name                      "test", "stripe", ...
//   live                      false for pretend money (pages then say "test mode")
//
//   createCheckout({ sale, description, returnUrl, cancelUrl })
//       -> { checkoutId, redirectUrl }
//     Start a payment for `sale` (sale.amount in the smallest unit of sale.currency; sale.fee is the
//     host's whole fee and sale.platform_fee its own part, for split payments). The reader's browser
//     is sent to redirectUrl. After paying, the service sends them to returnUrl (or cancelUrl).
//
//   confirm({ sale, params })
//       -> { status: 'paid' | 'pending' | 'failed', paymentId?, fee?, reason? }
//     Ask whether the sale is paid (called when the reader comes back). `fee`, if given, is the
//     payment service's real fee; it replaces the estimate in the sale record.
//
//   refund({ sale }) -> { refundId }
//     Give the money back (called from the author's dashboard).
//
//   verifyWebhook({ headers, rawBody })
//       -> { type: 'paid' | 'failed' | 'refunded' | 'ignored', checkoutId, paymentId?, fee? }
//     Check that a notification really came from the payment service (signature), then say what
//     happened. Throw if the signature is wrong.
//
// The host never sees card numbers with a real adapter: readers type them on the payment service's
// own page. Only the test adapter has a pretend card form, clearly marked "test mode".
import { createTestAdapter } from './test-adapter.mjs';
import { createStripeAdapter } from './stripe-adapter.mjs';

export function createAdapter(config, deps) {
  const name = config.payments.adapter || 'test';
  if (name === 'test') return createTestAdapter(config.payments.test || {}, deps);
  if (name === 'stripe') return createStripeAdapter(config.payments.stripe || {}, deps);
  if (typeof name === 'object' && name) return name; // an adapter object passed in by code (tests, embedding)
  throw new Error(`Unknown payment adapter "${name}"`);
}
