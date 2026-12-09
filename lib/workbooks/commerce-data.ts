import 'server-only';
import { supabase, demo } from '../session';
import type { CourseOffer } from './commerce';

export async function loadCommerce(slug: string): Promise<CourseOffer | null> {
  const client = demo ? null : await supabase();
  if (!client) return null;
  const { data, error } = await client.rpc('course_public_offer', { book_slug: slug });
  if (error) throw new Error('The course offer could not load.');
  return data as CourseOffer | null;
}
