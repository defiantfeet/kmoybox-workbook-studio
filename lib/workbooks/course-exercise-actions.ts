'use server';

import { z } from 'zod';
import { moduleAvailable } from '../becoming/content-catalog';
import { publishedGrowthContent } from '../becoming/content-data';
import { demo, supabase } from '../session';
import { changeDemoWorkbooks } from './demo-store';
import { exerciseAnswers } from './exercise-schema';
import { lessonActivities } from './course-tool-catalog';
import { slugSchema, type ModuleContent } from './schema';

type Result = { status: 'saved'; version: number }
  | { status: 'conflict' | 'changed' | 'unavailable' | 'invalid' | 'error' | 'login' };
const context = z.object({
  slug: slugSchema, lessonId: z.uuid(), key: z.string().regex(/^(growth:[a-z0-9-]{1,64}|custom:[a-f0-9-]{36})$/),
  revision: z.number().int().positive(),
});

export async function saveCourseExercise(target: z.infer<typeof context>, version: number, raw: unknown): Promise<Result> {
  const parsed = context.safeParse(target);
  if (!parsed.success || !Number.isInteger(version) || version < 0 || version > 2147483646) return { status: 'invalid' };
  const { slug, lessonId, key, revision } = parsed.data;
  if (demo) {
    return changeDemoWorkbooks(state => {
      const book = state.books.find(item => item.slug === slug);
      const lesson = state.modules.find(item => item.id === lessonId && item.workbook_slug === slug);
      if (!book?.course || book.course_visibility === 'archived' || book.course_visibility === 'unpublished' || !lesson?.published) {
        return { status: 'unavailable' };
      }
      if (lesson.revision !== revision) return { status: 'changed' };
      const activity = lessonActivities(lesson.published).find(item => item.key === key);
      if (!activity) return { status: 'unavailable' };
      const answers = exerciseAnswers(activity.fields, raw);
      if (!answers) return { status: 'invalid' };
      const attempts = state.exerciseAttempts ??= [];
      const index = attempts.findIndex(item => item.course_slug === slug && item.lesson_id === lessonId && item.exercise_key === key);
      const previous = attempts[index];
      if (previous && JSON.stringify(previous.answers) === JSON.stringify(answers)) return { status: 'saved', version: previous.version };
      if ((previous?.version ?? 0) !== version) return { status: 'conflict' };
      const updated = { course_slug: slug, lesson_id: lessonId, exercise_key: key, answers,
        version: version + 1, updated_at: new Date().toISOString() };
      if (index < 0) attempts.push(updated);
      else attempts[index] = updated;
      return { status: 'saved', version: updated.version };
    });
  }

  const client = await supabase(true);
  if (!client) return { status: 'login' };
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError && (!authError.status || authError.status >= 500 || authError.status === 429)) return { status: 'error' };
  if (!user) return { status: 'login' };
  const access = await client.rpc('engine_can_read_workbook', { book_slug: slug });
  if (access.error) return { status: 'error' };
  if (access.data !== true) return { status: 'unavailable' };
  const { data, error } = await client.from('engine_modules').select('content,revision')
    .eq('workbook_slug', slug).eq('id', lessonId).maybeSingle();
  if (error) return { status: 'error' };
  if (!data) return { status: 'unavailable' };
  if (data.revision !== revision) return { status: 'changed' };
  const activity = lessonActivities(data.content as ModuleContent).find(item => item.key === key);
  if (!activity) return { status: 'unavailable' };
  if (activity.tool) {
    const published = await publishedGrowthContent(client);
    if (!moduleAvailable(published, activity.tool)) return { status: 'unavailable' };
  }
  const answers = exerciseAnswers(activity.fields, raw);
  if (!answers) return { status: 'invalid' };
  const saved = await client.rpc('save_course_exercise', {
    book_slug: slug, lesson: lessonId, instance: key, expected: version, content_revision: revision, response: answers,
  });
  if (saved.error || !saved.data) return { status: 'error' };
  return saved.data as Result;
}
