import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { cookies } from 'next/headers';
import type { Answer, Goal, GoalActivity, Journal, Milestone } from '../model';
import example from '../../content/the-dancer-mindset.json';
import { moduleSchema, type ModuleProgress, type ModuleRecord, type WorkbookRecord } from './schema';

import { beyondTheBoxDraft } from './course-draft';

import type { ExerciseAnswers, ExerciseAttempt } from './exercise-schema';
import type { CourseBuilderState, CourseRelease } from './course-builder-model';

export type DemoState = { books: (WorkbookRecord & { demoPrice?: number })[];
  learning?: Record<string, { last_lesson_id: string | null; last_visited_at: string | null; enrolled_at?: string; completed_at?: string | null }>;
  exerciseAttempts?: ExerciseAttempt[];
  assessmentAttempts?: { course_slug: string; lesson_id: string; exercise_key: string; submission_id: string;
    lesson_revision: number; answers: ExerciseAnswers; submitted_at: string }[];
  builders?: Record<string, CourseBuilderState & { release?: CourseRelease }>;
  covers?: Record<string, { mime: string; image: string; slug: string }>; modules: ModuleRecord[]; progress: ModuleProgress[]; journal?: Journal[]; goals?: Goal[]; milestones?: Milestone[]; activity?: GoalActivity[]; legacyAnswers?: Answer[] };

function initialState(): DemoState {
  const { book, drafts } = beyondTheBoxDraft();
  return {
    books: [{ ...example.workbook, sample: true }, book],
    modules: [...drafts, ...example.modules.map(({ id, content }) => {
      const draft = moduleSchema.parse(content);
      return { id, workbook_slug: example.workbook.slug, draft, published: draft, revision: 1, edit_version: 1 };
    })],
    progress: [],
  };
}

let database: DatabaseSync | undefined;
function db() {
  if (!database) {
    mkdirSync('.studio-demo', { recursive: true, mode: 0o700 });
    database = new DatabaseSync('.studio-demo/workbooks.sqlite');
    database.exec('pragma busy_timeout = 5000; create table if not exists sessions (id text primary key, state text not null)');
  }
  return database;
}

function snapshot(id: string | undefined): DemoState {
  if (!id) return initialState();
  const row = db().prepare('select state from sessions where id = ?').get(id);
  if (!row) return initialState();
  const state = JSON.parse(String(row.state)) as DemoState;
  const { book, drafts } = beyondTheBoxDraft();
  if (!state.books.some(item => item.slug === book.slug)) {
    state.books.push(book);
    state.modules.push(...drafts);
  }
  for (const [slug, builder] of Object.entries(state.builders ?? {})) {
    if (!builder.release || !builder.release_at || Date.parse(builder.release_at) > Date.now()) continue;
    applyDemoCourseRelease(state, slug, builder.release);
    builder.release = undefined;
    builder.release_at = null;
    builder.version++;
  }
  return state;
}

const cookie = 'studio-workbook-session';
export async function demoWorkbookSession() {
  return (await cookies()).get(cookie)?.value;
}
export async function readDemoWorkbooks() {
  return snapshot(await demoWorkbookSession());
}

export async function changeDemoWorkbooks<T>(change: (state: DemoState) => T): Promise<T> {
  const jar = await cookies();
  const id = jar.get(cookie)?.value ?? crypto.randomUUID();
  const database = db();
  database.exec('begin immediate');
  try {
    const state = snapshot(id);
    const result = change(state);
    database.prepare('insert into sessions values (?, ?) on conflict(id) do update set state = excluded.state')
      .run(id, JSON.stringify(state));
    database.exec('commit');
    jar.set(cookie, id, { httpOnly: true, sameSite: 'lax', path: '/' });
    return result;
  } catch (error) {
    if (database.isTransaction) database.exec('rollback');
    throw error;
  }
}

export function applyDemoCourseRelease(state: DemoState, slug: string, release: CourseRelease) {
  const book = state.books.find(item => item.slug === slug);
  if (!book) return;
  book.course_visibility = 'available';
  if (release.settings) {
    const { title, summary, course, amount } = release.settings;
    Object.assign(book, { title, summary, course, demoPrice: amount });
  }
  for (const lesson of release.lessons) {
    const item = state.modules.find(unit => unit.id === lesson.id);
    if (!item) continue;
    item.published = lesson.content;
    item.revision = lesson.revision;
  }
  refreshDemoCourseCompletion(state, slug);

}

export function refreshDemoCourseCompletion(state: DemoState, slug: string) {
  const record = state.learning?.[slug];
  if (!record) return;
  const required = state.modules.filter(item => item.workbook_slug === slug && item.published
    && item.published.courseLesson?.required !== false);
  const complete = required.length > 0 && required.every(lesson => state.progress.some(item =>
    item.module_id === lesson.id && item.completed && item.revision === lesson.revision));
  record.completed_at = complete ? record.completed_at ?? new Date().toISOString() : null;
}
