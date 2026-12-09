'use server';

import { z } from 'zod';
import { moduleAvailable } from '../becoming/content-catalog';
import { publishedGrowthContent } from '../becoming/content-data';
import { demo, supabase } from '../session';
import { identityReflectionPhase, reflectionRatings } from './identity-reflection';
import { changeDemoWorkbooks } from './demo-store';
import { exerciseAnswers, hasExerciseResponse } from './exercise-schema';
import { lessonActivities } from './course-tool-catalog';
import { slugSchema, type ModuleContent } from './schema';

type Result = { status: 'saved'; version: number; completed?: boolean; assessmentCount?: number }
  | { status: 'conflict' | 'changed' | 'unavailable' | 'invalid' | 'error' | 'login' };
const context = z.object({
  slug: slugSchema, lessonId: z.uuid(), key: z.string().regex(/^(growth:[a-z0-9-]{1,64}|custom:[a-f0-9-]{36})$/),
  revision: z.number().int().positive(),
});

export async function saveCourseExercise(target: z.infer<typeof context>, version: number, raw: unknown, submission?: string): Promise<Result> {
  const parsed = context.safeParse(target);
  if (!parsed.success || !Number.isInteger(version) || version < 0 || version > 2147483646) return { status: 'invalid' };
  if (submission !== undefined && !z.uuid().safeParse(submission).success) return { status: 'invalid' };
  const { slug, lessonId, key, revision } = parsed.data;
  const identityPhase = identityReflectionPhase(slug, key);
  if (demo) {
    return changeDemoWorkbooks(state => {
      const book = state.books.find(item => item.slug === slug);
      const lesson = state.modules.find(item => item.id === lessonId && item.workbook_slug === slug);
      if (!book?.course || book.course_visibility === 'archived' || book.course_visibility === 'unpublished' || !lesson?.published) {
        return { status: 'unavailable' };
      }
      if (identityPhase === 'final' && !state.progress.some(record => record.module_id === lessonId && record.revision === revision && record.completed)) {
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
      const identical = previous && JSON.stringify(previous.answers) === JSON.stringify(answers);
      if (!identical && (previous?.version ?? 0) !== version) return { status: 'conflict' };
      if (submission && (!canSubmit(answers, activity) || (identityPhase && !reflectionRatings(answers)))) return { status: 'invalid' };
      const completed = Boolean(submission || (identical && previous.completed_revision === revision));
      const stamp = new Date().toISOString();
      const updated = {
        course_slug: slug, lesson_id: lessonId, exercise_key: key, answers,
        version: identical ? previous.version : version + 1, updated_at: identical ? previous.updated_at : stamp,
        completed_at: completed ? (identical && previous.completed_revision === revision ? previous.completed_at : stamp) : null,
        completed_revision: completed ? revision : null,
      };
      if (index < 0) {
        attempts.push(updated);
        const learning = state.learning ??= {};
        learning[slug] ??= { enrolled_at: stamp, last_lesson_id: null, last_visited_at: null };
      } else attempts[index] = updated;
      let assessmentCount: number | undefined;
      if (submission && activity.assessment) {
        const history = state.assessmentAttempts ??= [];
        const matches = history.filter(record => record.course_slug === slug && record.lesson_id === lessonId && record.exercise_key === key);
        assessmentCount = matches.length;
        if (!matches.some(record => record.submission_id === submission)) {
          history.push({ course_slug: slug, lesson_id: lessonId, exercise_key: key, submission_id: submission,
            lesson_revision: revision, answers, submitted_at: stamp });
          assessmentCount++;
        }
      }
      return { status: 'saved', version: updated.version, completed, assessmentCount };
    });
  }

  const client = await supabase(true);
  if (!client) return { status: 'login' };
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError && (!authError.status || authError.status >= 500 || authError.status === 429)) return { status: 'error' };
  if (!user) return { status: 'login' };
  const access = await client.rpc('engine_can_read_lesson', { book_slug: slug, lesson: lessonId });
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
  if (submission && (!canSubmit(answers, activity) || (identityPhase && !reflectionRatings(answers)))) return { status: 'invalid' };
  const args = { book_slug: slug, lesson: lessonId, instance: key, expected: version, content_revision: revision, response: answers };
  const saved = submission ? await client.rpc('submit_course_exercise', { ...args, submission })
    : await client.rpc('save_course_exercise', args);
  if (saved.error?.code === '23514') return { status: 'invalid' };
  if (saved.error || !saved.data) return { status: 'error' };
  return saved.data as Result;
}

function canSubmit(answers: ReturnType<typeof exerciseAnswers>, activity: ReturnType<typeof lessonActivities>[number]) {
  return !!answers && (activity.assessment
    ? activity.fields.every(field => hasExerciseResponse(answers[field.id]))
    : Object.values(answers).some(hasExerciseResponse));
}
