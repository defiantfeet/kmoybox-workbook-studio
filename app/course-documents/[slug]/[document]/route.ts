import { createHash } from 'node:crypto';
import { z } from 'zod';
import { account } from '../../../../lib/data';
import { demo } from '../../../../lib/session';
import { certificateEligible } from '../../../../lib/workbooks/course-certificate';
import { loadCourseExercise } from '../../../../lib/workbooks/course-exercise-data';
import { certificatePdf, documentUnavailable, growthPlanPdf } from '../../../../lib/workbooks/course-pdfs';
import { demoWorkbookSession } from '../../../../lib/workbooks/demo-store';
import { growthPlanId, growthPlanKey } from '../../../../lib/workbooks/growth-plan';
import { publishedWorkbook } from '../../../../lib/workbooks/repository';
import { slugSchema } from '../../../../lib/workbooks/schema';

export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ slug: string; document: string }> }) {
  const { slug, document } = await params;
  if (!slugSchema.safeParse(slug).success || (document !== 'growth-plan' && document !== 'certificate')) return documentUnavailable();
  const workbook = await publishedWorkbook(slug);
  if (!workbook?.book.course || !workbook.fullAccess) return documentUnavailable();

  if (document === 'growth-plan') {
    const lessonId = z.uuid().safeParse(new URL(request.url).searchParams.get('lesson'));
    if (!lessonId.success || !workbook.modules.some(lesson => lesson.id === lessonId.data &&
      lesson.content.courseLesson?.activities?.some(item => item.id === growthPlanId))) return documentUnavailable();
    const { activity, initial, version } = await loadCourseExercise(workbook, lessonId.data, growthPlanKey);
    if (!version) return documentUnavailable();
    return growthPlanPdf(slug, workbook.book.title, activity.fields, initial);
  }

  const required = workbook.modules.filter(lesson => lesson.content.courseLesson && lesson.content.courseLesson.required !== false);
  const completed = required.filter(lesson => lesson.completed);
  if (!certificateEligible(slug, required.length, completed.length)) return documentUnavailable();
  const completedAt = completed.flatMap(lesson => lesson.completedAt ?? []).sort().at(-1);
  if (!completedAt) return documentUnavailable();

  const session = demo ? null : await account();
  const owner = session?.user.id ?? await demoWorkbookSession();
  if (!owner) return documentUnavailable();
  const profile = session ? await session.client.from('profiles').select('display_name').eq('id', session.user.id).single() : null;
  if (profile?.error) throw new Error('Your display name could not be loaded.');
  const name = demo ? 'Alex Morgan' : profile?.data?.display_name?.trim();
  if (!name) return documentUnavailable();

  // The identifier is stable across repeat downloads and does not expose the account ID.
  const identifier = 'KMOY-' + createHash('sha256').update(JSON.stringify(['course-certificate-v1', demo, owner, slug]))
    .digest('hex').slice(0, 32).toUpperCase();
  return certificatePdf({ slug, course: workbook.book.title, name, completedAt, identifier, sample: demo });
}
