import 'server-only';

import { academicReferenceSchema, orderReferences, publicReference, type AcademicReference } from './academic-schema';
import { readDemoWorkbooks } from './demo-store';
import { editorLibrary } from './repository';
import { demo, supabase } from '../session';

export async function courseAcademicReferences(slug: string, draft: boolean) {
  if (draft || demo) {
    const library = draft ? await editorLibrary(slug) : await readDemoWorkbooks();
    const course = library.books.find(item => item.slug === slug && item.course);
    const lessons = library.modules.filter(item => item.workbook_slug === slug);
    if (!course || (!draft && (!lessons.some(item => item.published) ||
      (course.course_visibility && course.course_visibility !== 'available')))) return null;
    const references = lessons.flatMap(item => {
      const data = (draft ? item.draft : item.published)?.courseLesson;
      return [...(data?.bibliography ?? []), ...(data?.foundations ?? []).flatMap(found => found.references)];
    });
    return { title: course.title, references: orderReferences(draft ? references : references.filter(publicReference)) };
  }
  const client = await supabase();
  if (!client) return null;
  const result = await client.rpc('public_course_academics', { book_slug: slug });
  if (result.error) throw new Error('The references could not be loaded.');
  if (!result.data) return null;
  const references = (result.data.references as unknown[]).flatMap(item => {
    const parsed = academicReferenceSchema.safeParse(item);
    return parsed.success && publicReference(parsed.data) ? [parsed.data] : [];
  });
  return { title: result.data.title as string, references: orderReferences(references as AcademicReference[]) };
}
