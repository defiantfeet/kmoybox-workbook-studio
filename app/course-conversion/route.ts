import { z } from 'zod';
import { supabase } from '../../lib/session';
import { slugSchema } from '../../lib/workbooks/schema';

const event = z.object({ slug: slugSchema, kind: z.enum(['landing_view', 'assessment_start', 'free_lesson_start']) });

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return new Response(null, { status: 403 });
  const body = await request.text();
  if (body.length > 256) return new Response(null, { status: 400 });
  let input: unknown;
  try { input = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
  const parsed = event.safeParse(input);
  if (!parsed.success) return new Response(null, { status: 400 });
  const client = await supabase();
  const result = await client?.rpc('count_course_conversion', { book_slug: parsed.data.slug, event_kind: parsed.data.kind });
  return new Response(null, { status: result?.error ? 503 : 204 });
}
