'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '../actions';
import { demo, supabase } from '../session';
import { changeDemoWorkbooks, refreshDemoCourseCompletion } from './demo-store';
import { publishedWorkbook, syncCourseReleases } from './repository';
import { readAnswers, slugSchema } from './schema';
import { identityReflectionHref, identityReflectionIds } from './identity-reflection';
import { recordCourseVisit } from './course-visit';


export async function enrollCourse(slug: string): Promise<ActionState> {
  const workbook = await publishedWorkbook(slug);
  if (!workbook?.book.course || !await recordCourseVisit(slug, null, null)) return { error: true, message: 'This course is unavailable for enrollment.' };
  revalidatePath('/my-workbooks');
  const initial = workbook.modules[0];
  if (slug === 'beyond-the-box' && initial.content.courseLesson?.activities?.some(item => item.id === identityReflectionIds.initial)) {
    redirect(identityReflectionHref(initial.id, 'initial'));
  }
  redirect('/workbooks/' + slug + '?module=' + initial.id);
}

type Result = { status: 'saved'; version: number; completed: boolean; needsAnswers: boolean; completionChanged?: boolean }
  | { status: 'error' | 'invalid' | 'changed' | 'conflict' | 'unavailable'; message?: string };

export async function autosaveCourseLesson(
  slug: string, lesson: string, revision: number, version: number, complete: boolean, form: FormData,
): Promise<Result> {
  if (!slugSchema.safeParse(slug).success || !z.uuid().safeParse(lesson).success
    || !Number.isInteger(revision) || revision <= 0 || !Number.isInteger(version) || version < 0) return { status: 'invalid' };

  if (demo) {
    const result = await changeDemoWorkbooks<Result>(state => {
      const book = state.books.find(item => item.slug === slug && item.course);
      const module = state.modules.find(item => item.id === lesson && item.workbook_slug === slug);
      if (!book || (book.course_visibility && book.course_visibility !== 'available') || !module?.published) return { status: 'unavailable' };
      if (module.revision !== revision) return { status: 'changed' };
      const parsed = readAnswers(module.published, form);
      if (!parsed.ok) return { status: 'invalid', message: parsed.error };
      const previous = state.progress.find(item => item.module_id === lesson);
      const savedVersion = previous?.write_version ?? (previous ? 1 : 0);
      const completed = parsed.complete && (complete || Boolean(previous?.completed && previous.revision === revision));
      if (previous?.revision === revision && previous.completed === completed
        && JSON.stringify(previous.answers) === JSON.stringify(parsed.answers)) {
        return { status: 'saved', completed, version: savedVersion, needsAnswers: complete && !completed };
      }
      if (savedVersion !== version) return { status: 'conflict' };
      const now = new Date().toISOString();
      state.progress = [...state.progress.filter(item => item.module_id !== lesson), {
        module_id: lesson, revision, answers: parsed.answers, completed, write_version: savedVersion + 1, updated_at: now,
        completed_at: completed ? (previous?.completed && previous.revision === revision ? previous.completed_at ?? previous.updated_at : now) : null,
      }];
      const learning = state.learning ??= {};
      learning[slug] ??= { last_lesson_id: null, last_visited_at: null, enrolled_at: now };
      refreshDemoCourseCompletion(state, slug);
      return { status: 'saved', completed, version: savedVersion + 1, needsAnswers: complete && !completed,
        completionChanged: completed !== Boolean(previous?.completed && previous.revision === revision) };
    });
    if (result.status === 'saved' && result.completionChanged) revalidatePath('/my-workbooks');
    return result;
  }

  const client = await supabase(true);
  if (!client) return { status: 'unavailable' };
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError && (!authError.status || authError.status >= 500 || authError.status === 429)) return { status: 'error' };
  if (!auth.user) return { status: 'unavailable', message: 'Sign in again to save your responses.' };
  await syncCourseReleases(client);
  const access = await client.rpc('engine_can_read_lesson', { book_slug: slug, lesson: lesson });
  if (access.error) return { status: 'error' };
  if (!access.data) return { status: 'unavailable' };
  const { data, error } = await client.from('engine_modules').select('content,revision').eq('id', lesson).eq('workbook_slug', slug).maybeSingle();
  if (error) return { status: 'error' };
  if (!data?.content?.courseLesson) return { status: 'unavailable' };
  if (data.revision !== revision) return { status: 'changed' };
  const parsed = readAnswers(data.content, form);
  if (!parsed.ok) return { status: 'invalid', message: parsed.error };
  const saved = await client.rpc('save_course_lesson', { book_slug: slug, lesson, content_revision: revision, expected: version,
    response: parsed.answers, complete, valid_complete: parsed.complete });
  if (saved.error || !saved.data) return { status: saved.error?.code === '23514' ? 'changed' : 'error' };
  if (saved.data.status !== 'saved') return saved.data as Result;
  if (saved.data.completionChanged) revalidatePath('/my-workbooks');
  return { ...saved.data, needsAnswers: complete && !saved.data.completed };
}
