import Stripe from 'stripe';

if (process.env.VERCEL_ENV === 'production' && process.env.STUDIO_LIVE_CHECKOUT === '1') {
  const key = (process.env.STUDIO_STRIPE_LIVE_KEY ?? process.env.STRIPE_SECRET_KEY)?.trim();
  if (!/^(sk|rk)_live_\S+$/.test(key ?? '')) {
    if (key?.startsWith('pk_')) throw new Error('Studio received a publishable key; a restricted live server key is required.');
    if (/^(sk|rk)_test_/.test(key ?? '')) throw new Error('Studio received a sandbox server key; a live one is required.');
    throw new Error('Studio requires a live Stripe server key. Configure STUDIO_STRIPE_LIVE_KEY in Production.');
  }
  if (!process.env.STRIPE_LIVE_WEBHOOK_SECRET?.startsWith('whsec_')) throw new Error('Missing live webhook signing secret.');
  const stripe = new Stripe(key);
  const price = await stripe.prices.retrieve('price_1UkUvOAA9bWcXVh0kAxkUzeZ');
  if (!price.active || !price.livemode || price.type !== 'one_time' || price.unit_amount !== 900 ||
      price.currency !== 'usd' || price.product !== 'kmoybox_holiday_boundaries_toolkit') {
    throw new Error('The configured account cannot deliver the approved live toolkit price.');
  }
}
