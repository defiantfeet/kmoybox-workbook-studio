import 'server-only';

import Stripe from 'stripe';

export const livePayments = process.env.VERCEL_ENV === 'production' && process.env.STUDIO_LIVE_CHECKOUT === '1';

export function checkoutStripe(live = livePayments) {
  const key = live ? (process.env.STUDIO_STRIPE_LIVE_KEY ?? process.env.STRIPE_SECRET_KEY)?.trim() : process.env.STRIPE_TEST_SECRET_KEY;
  const pattern = live ? /^(sk|rk)_live_\S+$/ : /^(sk|rk)_test_\S+$/;
  if (!key || !pattern.test(key)) return null;
  return new Stripe(key, { maxNetworkRetries: 2, timeout: 15_000 });
}

export function testStripe() {
  return checkoutStripe(false);
}

export function webhookSecret() {
  const secret = livePayments ? process.env.STRIPE_LIVE_WEBHOOK_SECRET : process.env.STRIPE_TEST_WEBHOOK_SECRET;
  return secret?.startsWith('whsec_') ? secret : null;
}
