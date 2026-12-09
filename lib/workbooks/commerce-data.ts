import 'server-only';
import { supabase, demo } from '../session';
import { liveCourseOffer, liveCourseSalesEnabled } from '../payments/live-course';
import type { CourseOffer } from './commerce';

export async function loadCommerce(slug: string): Promise<CourseOffer | null> {
  const client = demo ? null : await supabase();
  if (!client) return null;
  const { data, error } = await client.rpc('course_public_offer', { book_slug: slug });
  if (error) throw new Error('The course offer could not load.');
  const offer = data as CourseOffer | null;
  if (offer?.paid && process.env.VERCEL_ENV === 'production'
    && (process.env.STUDIO_LIVE_CHECKOUT !== '1' || !liveCourseSalesEnabled() || !liveCourseOffer(slug))) {
    return { ...offer, purchasable: false };
  }
  return offer;
}
