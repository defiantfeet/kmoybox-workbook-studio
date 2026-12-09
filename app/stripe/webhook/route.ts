import { accountAdmin } from '../../../lib/auth/credentials';
import { hasLiveCourseSession } from '../../../lib/payments/live-course';
import { paymentEvent, verifyStripeEvent } from '../../../lib/payments/events';
import { checkoutStripe, livePayments, webhookSecret } from '../../../lib/payments/stripe';
import { demo } from '../../../lib/session';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const stripe = checkoutStripe();
  const secret = webhookSecret();
  if (demo || !stripe || !secret) return new Response(null, { status: 503 });
  const signature = request.headers.get('stripe-signature');
  if (!signature) return new Response(null, { status: 400 });

  let event;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) > 1024 * 1024) return new Response(null, { status: 413 });
    event = verifyStripeEvent(stripe, body, signature, secret, livePayments);
  } catch {
    return new Response(null, { status: 400 });
  }

  try {
    const payment = await paymentEvent(event, {
      payment: id => stripe.paymentIntents.retrieve(id),
      refunds: id => stripe.refunds.list({ payment_intent: id, limit: 100 }),
    }, livePayments);
    if (!payment) return new Response(null, { status: 204 });
    const admin = accountAdmin();
    if (!admin) return new Response(null, { status: 503 });
    if (process.env.VERCEL_ENV === 'production') {
      const purchase = await admin.from('workbook_purchases').select('workbook_slug,stripe_session_id').eq('id', payment.purchase_id).maybeSingle();
      if (purchase.error) return new Response(null, { status: 500 });
      // A live course Checkout is bound before its URL is returned. Honor its
      // payment and refund events even if new course sales have been disabled.
      if (!livePayments || !purchase.data || (purchase.data.workbook_slug !== 'holiday-boundaries-toolkit'
        && !hasLiveCourseSession(purchase.data.stripe_session_id))) return new Response(null, { status: 204 });
    }
    const result = await admin.rpc('record_workbook_payment', payment);
    if (result.error) return new Response(null, { status: 500 });
    if (result.data === 'mismatch') console.error('Stripe event did not match its Studio purchase', event.id);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 500 });
  }
}
