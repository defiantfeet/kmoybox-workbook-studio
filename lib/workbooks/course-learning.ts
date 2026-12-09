import 'server-only';

import { account } from '../data';
import { demo } from '../session';
import { readDemoWorkbooks } from './demo-store';
import { workbookLibrary } from './repository';
import { ordered, type WorkbookOffer } from './schema';

export type CourseOutlineLesson = {
  locked?: boolean; id: string; chapter: string; chapter_order: number; lesson_order: number; title: string;
  objective: string; minutes: number; required?: boolean; completed?: boolean; started?: boolean;
};
export type CourseProgress = { slug: string; lesson_count: number; completed_count: number; last_lesson_id: string | null; completed_at?: string | null };

export async function courseOutline(book: WorkbookOffer): Promise<CourseOutlineLesson[]> {
  if (demo) {
    const { modules } = await readDemoWorkbooks();
    return ordered(modules.flatMap(item => item.workbook_slug === book.slug && item.published
      ? [{ id: item.id, content: item.published }] : [])).flatMap(({ id, content }) => content.courseLesson ? [{
      id, chapter: content.chapter, chapter_order: content.chapterOrder, lesson_order: content.order,
      title: content.title, objective: content.courseLesson.objective, minutes: content.courseLesson.durationMinutes, required: content.courseLesson.required !== false,
    }] : []);
  }
  const { client } = await account();
  const { data, error } = await client.rpc('course_overview', { book_slug: book.slug });
  if (error) throw new Error('The course curriculum could not be loaded.');
  return data ?? [];
}

export async function learningProgress(offers?: WorkbookOffer[]) {
  const books = (offers ?? await workbookLibrary()).filter(book => book.course);
  if (!books.length) return [];
  let progress: CourseProgress[];
  if (demo) {
    const state = await readDemoWorkbooks();
    progress = books.flatMap(book => {
      const lessons = state.modules.filter(item => item.workbook_slug === book.slug && item.published);
      const learning = state.learning?.[book.slug];
      if (!learning && !state.progress.some(item => lessons.some(lesson => lesson.id === item.module_id))
        && !state.exerciseAttempts?.some(item => item.course_slug === book.slug)) return [];
      const required = lessons.filter(lesson => lesson.published?.courseLesson?.required !== false);
      const completed = required.flatMap(lesson => state.progress.find(saved => saved.module_id === lesson.id
        && saved.revision === lesson.revision && saved.completed) ?? []);
      const lastCompletion = completed.map(item => item.completed_at ?? item.updated_at).sort().at(-1);
      return [{
        slug: book.slug, lesson_count: required.length, completed_count: completed.length,
        last_lesson_id: learning?.last_lesson_id ?? null,
        completed_at: required.length && required.length === completed.length ? learning?.completed_at ?? lastCompletion : null,
      }];
    });
  } else {
    const { client } = await account();
    const { data, error } = await client.rpc('my_course_progress');
    if (error) throw new Error('Your enrolled courses could not be loaded.');
    progress = data ?? [];
  }
  const catalog = new Map(books.map(book => [book.slug, book]));
  return progress.flatMap(item => {
    const book = catalog.get(item.slug);
    return book ? [{ ...item, book }] : [];
  });
}
