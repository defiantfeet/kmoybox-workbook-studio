import 'server-only';

import { notFound } from 'next/navigation';
import { demo } from '../session';
import { readDemoWorkbooks } from './demo-store';
import { editorAccess, editorLibrary } from './repository';
import { inferredGroups, type CourseBuilderState, type CourseSettings } from './course-builder-model';
import { ordered } from './schema';

export async function courseBuilder(slug: string, existing?: Awaited<ReturnType<typeof editorLibrary>>) {
  const library = existing ?? await editorLibrary(slug);
  const book = library.books.find(item => item.slug === slug);
  if (!book?.course) notFound();
  const lessons = ordered(library.modules.flatMap(item => item.workbook_slug === slug && item.draft
    ? [{ ...item, content: item.draft, edit_version: item.edit_version ?? 1 }] : []));
  const published = lessons.some(item => item.revision > 0);
  let builder: CourseBuilderState | null;
  let stats: { enrolled: number; completed: number };
  let price: { amount: number; stripePriceId?: string | null } = { amount: 0 };
  if (demo) {
    const state = await readDemoWorkbooks();
    builder = state.builders?.[slug] ?? null;
    const progress = state.progress.filter(item => lessons.some(lesson => lesson.id === item.module_id));
    const live = lessons.filter(item => item.revision > 0);
    stats = {
      enrolled: Number(Boolean(state.learning?.[slug]) || progress.length > 0 || Boolean(state.exerciseAttempts?.some(item => item.course_slug === slug))),
      completed: Number(live.length > 0 && live.every(lesson => progress.some(item =>
        item.module_id === lesson.id && item.completed && item.revision === lesson.revision))),
    };
  } else {
    const { client } = await editorAccess();
    const [state, aggregate] = await Promise.all([
      client.from('course_builder_state').select('draft,groups,version,release_at').eq('slug', slug).maybeSingle(),
      client.rpc('course_builder_stats', { book_slug: slug }),
    ]);
    if (state.error || aggregate.error) throw new Error('The Course Builder could not load.');
    builder = state.data as CourseBuilderState | null;
    stats = aggregate.data;
    if (!builder?.draft) {
      const result = await client.rpc('course_builder_price', { book_slug: slug });
      if (result.error) throw new Error('Course pricing could not load.');
      price = result.data ?? price;
    }
  }
  const settings: CourseSettings = builder?.draft ?? { title: book.title, summary: book.summary, course: book.course, ...price };
  const inferred = inferredGroups(lessons.map(lesson => lesson.content));
  const groups = builder?.groups ? [...builder.groups, ...inferred.filter(item =>
    !builder?.groups?.some(group => group.order === item.order))].sort((a, b) => a.order - b.order) : inferred;
  return { book, lessons, settings, groups, stats, published, version: builder?.version ?? 0, scheduled: builder?.release_at ?? null };
}
