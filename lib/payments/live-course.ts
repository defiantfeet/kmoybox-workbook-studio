import { z } from 'zod';

const priceId = z.string().regex(/^price_[a-zA-Z0-9_]+$/);
const courseOffer = z.object({
  product: z.string().regex(/^prod_[a-zA-Z0-9_]+$/),
  prices: z.array(priceId).min(1),
}).strict();
const courseOffers = z.record(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), courseOffer);

type LiveCourseOffer = z.infer<typeof courseOffer>;

export function liveCourseOffer(slug: string, configuration = process.env.STUDIO_LIVE_COURSE_OFFERS): LiveCourseOffer | null {
  if (!configuration) return null;
  try {
    const parsed = courseOffers.safeParse(JSON.parse(configuration));
    return parsed.success && Object.hasOwn(parsed.data, slug) ? parsed.data[slug] : null;
  } catch {
    return null;
  }
}

export function liveCourseSalesEnabled() {
  return process.env.STUDIO_LIVE_COURSE_CHECKOUT === '1';
}

export function hasLiveCourseSession(sessionId: string | null | undefined) {
  return typeof sessionId === 'string' && sessionId.startsWith('cs_live_');
}
