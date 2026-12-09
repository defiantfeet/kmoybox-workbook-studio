import 'server-only';

import { z } from 'zod';
import { demo, supabase } from '../session';
import { changeDemoWorkbooks } from './demo-store';
import { slugSchema } from './schema';

export async function recordCourseVisit(slug: string, lesson: string | null, visited: string | null) {
  if (!slugSchema.safeParse(slug).success || (lesson && !z.uuid().safeParse(lesson).success)
    || (visited && !z.iso.datetime().safeParse(visited).success)) return false;
  if (demo) {
    return changeDemoWorkbooks(state => {
      const book = state.books.find(item => item.slug === slug && item.course);
      const units = state.modules.filter(item => item.workbook_slug === slug && item.published);
      if (!book || (book.course_visibility && book.course_visibility !== 'available') || !units.length
        || (lesson && !units.some(item => item.id === lesson))) return false;
      const learning = state.learning ??= {};
      const previous = learning[slug];
      if (lesson && visited && (!previous?.last_visited_at || previous.last_visited_at < visited)) {
        learning[slug] = { ...previous, enrolled_at: previous?.enrolled_at ?? new Date().toISOString(), last_lesson_id: lesson, last_visited_at: visited };
      } else if (!previous) learning[slug] = { enrolled_at: new Date().toISOString(), last_lesson_id: null, last_visited_at: null };
      return true;
    });
  }
  const client = await supabase(true);
  if (!client || !(await client.auth.getUser()).data.user) return false;
  const result = await client.rpc('record_course_visit', { book_slug: slug, lesson, visited_at: visited });
  return !result.error && result.data === true;
}
