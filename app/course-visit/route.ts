import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { recordCourseVisit } from '../../lib/workbooks/course-visit';
import { slugSchema } from '../../lib/workbooks/schema';

const visit = z.object({ slug: slugSchema, lesson: z.uuid(), visited: z.iso.datetime() });

export async function POST(request: Request) {
  const respond = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'private, no-store' } });
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin') return respond(403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return respond(415);
  const declaredSize = Number(request.headers.get('content-length'));
  if (declaredSize > 1024) return respond(413);
  const body = await request.text().catch(() => '');
  if (body.length > 1024) return respond(413);
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { return respond(400); }
  const result = visit.safeParse(parsed);
  if (!result.success) return respond(400);
  try {
    if (!await recordCourseVisit(result.data.slug, result.data.lesson, result.data.visited)) return respond(403);
    revalidatePath('/my-workbooks');
    return respond(204);
  } catch {
    return respond(503);
  }
}
