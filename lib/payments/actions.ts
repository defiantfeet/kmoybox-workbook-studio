'use server';

import { redirect } from 'next/navigation';
import { account } from '../data';
import { demo } from '../session';
import { accountAdmin } from '../auth/credentials';
import { authURL } from '../auth/recovery';
import type { ActionState } from '../actions';
import { syncCourseReleases } from '../workbooks/repository';
import { slugSchema } from '../workbooks/schema';
import { liveCourseOffer, liveCourseSalesEnabled } from './live-course';
import { checkoutStripe, livePayments, webhookSecret } from './stripe';

type Reserved = {
  id: string; amount: number; currency: string; stripe_price_id: string;
  stripe_session_id: string | null; created_at: string;
};

const error = (message: string): ActionState => ({ message, error: true });

export async function startWorkbookCheckout(slug: string): Promise<ActionState> {
  const production = process.env.VERCEL_ENV === 'production';
  const toolkit = slug === 'holiday-boundaries-toolkit';
  const liveCourse = production && !toolkit && liveCourseSalesEnabled() ? liveCourseOffer(slug) : null;
  if (demo || !slugSchema.safeParse(slug).success
    || (production && (!livePayments || (!toolkit && !liveCourse)))) {
    return error('Checkout is unavailable for this workbook.');
  }
  const { user, client } = await account();
  await syncCourseReleases(client);
  const commerce = await client.rpc('course_public_offer', { book_slug: slug });
  if (commerce.error) return error('Checkout could not start. Try again.');
  if (production && (liveCourse ? commerce.data?.paid !== true || commerce.data?.purchasable !== true : !!commerce.data)) {
    return error('Checkout is unavailable for this workbook.');
  }
  const successPath = commerce.data ? '/workbooks/' + slug + '?checkout=complete&learn=1' : '/purchases?checkout=complete';
  const successURL = authURL(successPath);
  const cancelURL = authURL('/workbooks/' + slug + (commerce.data ? '?upgrade=1&checkout=cancelled' : ''));
  if (!successURL || !cancelURL) return error('Checkout is temporarily unavailable.');
  if (commerce.data) await client.rpc('count_course_conversion', { book_slug: slug, event_kind: 'upgrade_click' });
  const stripe = checkoutStripe();
  const admin = accountAdmin();
  if (!stripe || !admin || !webhookSecret()) return error('Checkout is unavailable.');
  const reserved = await admin.rpc('reserve_workbook_checkout', { owner_id: user.id, book_slug: slug });
  if (reserved.error) return error('Checkout could not start. Try again.');
  if (!reserved.data) return error('This workbook is unavailable for purchase or already unlocked.');
  const order = reserved.data as Reserved;
  if (liveCourse && !liveCourse.prices.includes(order.stripe_price_id)) return error('This price is unavailable.');
  let destination: string;

  try {
    let session;
    if (order.stripe_session_id) {
      session = await stripe.checkout.sessions.retrieve(order.stripe_session_id);
    } else {
      // Stripe retains idempotency keys for at least 24 hours. Stop if an unknown
      // session could exist beyond that interval and let its webhook reconcile.
      if (Date.now() - Date.parse(order.created_at) >= 23 * 60 * 60 * 1000) {
        return error('An earlier Checkout is awaiting reconciliation.');
      }
      const price = await stripe.prices.retrieve(order.stripe_price_id);
      if (price.livemode !== livePayments || !price.active || price.type !== 'one_time'
        || price.unit_amount !== order.amount || price.currency !== order.currency
        || (liveCourse && price.product !== liveCourse.product)) {
        return error('This price is unavailable.');
      }
      const metadata = { studio_purchase_id: order.id };
      session = await stripe.checkout.sessions.create({
        integration_identifier: 'kmoybox-studio-ehqvaxkc',
        mode: 'payment',
        automatic_tax: { enabled: false },
        line_items: [{ price: order.stripe_price_id, quantity: 1 }],
        client_reference_id: order.id,
        metadata,
        payment_intent_data: { metadata },
        success_url: successURL.href,
        cancel_url: cancelURL.href,
      }, { idempotencyKey: 'studio-workbook-' + order.id });
      if (session.livemode !== livePayments || !session.id.startsWith(livePayments ? 'cs_live_' : 'cs_test_')) return error('Checkout is unavailable.');
      const bound = await admin.rpc('bind_workbook_checkout', { purchase_id: order.id, session_id: session.id });
      if (bound.error || bound.data !== true) return error('Checkout could not be saved. Try again.');
    }

    if (session.livemode !== livePayments || !session.id.startsWith(livePayments ? 'cs_live_' : 'cs_test_')
      || session.metadata?.studio_purchase_id !== order.id) return error('Checkout is unavailable.');
    if (session.status === 'expired') return error('This Checkout expired. Try again after Stripe updates the purchase status.');
    if (session.status === 'complete') {
      destination = successPath;
    } else {
      if (!session.url || new URL(session.url).origin !== 'https://checkout.stripe.com') return error('Checkout is unavailable.');
      destination = session.url;
    }
  } catch {
    return error('Stripe Checkout could not start. Try again.');
  }
  if (commerce.data && destination.startsWith('https://')) {
    await client.rpc('count_course_conversion', { book_slug: slug, event_kind: 'checkout_start' });
  }
  redirect(destination);
}
