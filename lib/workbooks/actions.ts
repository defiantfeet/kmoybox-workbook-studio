'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { ActionState } from '../actions';
import { account, demoSnapshot } from '../data';
import { demo } from '../session';
import { changeDemoWorkbooks } from './demo-store';
import { editorAccess, editorLibrary, publishedWorkbook } from './repository';
import { beyondTheBoxCommerce } from './commerce';
import { beyondTheBoxDraft } from './course-draft';
import { courseSchema, moduleSchema, readAnswers, workbookSchema, type ModuleContent, type ModuleProgress } from './schema';

const error = (message: string): ActionState => ({ message, error: true });
const invalidVersion = 'This module changed. Reload before making another change.';
const field = (form: FormData, key: string) => String(form.get(key) ?? '');

export async function saveModuleResponses(slug: string, id: string, revision: number, _: ActionState, form: FormData): Promise<ActionState> {
  const workbook = await publishedWorkbook(slug);
  const module = workbook?.modules.find(item => item.id === id);
  if (!workbook || !module || module.revision !== revision) return error(invalidVersion);
  const parsed = readAnswers(module.content, form);
  if (!parsed.ok) return error(parsed.error);
  const unit = workbook.book.course ? 'lesson' : 'module';
  const completing = field(form, 'intent') === 'complete';
  const completed = parsed.complete && (completing || module.completed);
  const record: ModuleProgress = { module_id: id, revision, answers: parsed.answers, completed, updated_at: new Date().toISOString() };

  if (demo) {
    const saved = await changeDemoWorkbooks(state => {
      if (!state.modules.some(item => item.id === id && item.revision === revision)) return false;
      state.progress = [...state.progress.filter(item => item.module_id !== id), record];
      return true;
    });
    if (!saved) return error(invalidVersion);
  } else {
    const { client, user } = await account(true);
    const result = await client.from('engine_progress').upsert({ user_id: user.id, ...record });
    if (result.error) return error(result.error.code === '23514' ? invalidVersion : 'Could not save your responses. Try again.');
  }
  revalidatePath('/workbooks/' + slug);
  if (completing && !completed) return error('Draft saved. Answer every exercise before completing the ' + unit + '.');
  return { message: completing ? (workbook.book.course ? 'Lesson completed.' : 'Module completed.') : 'Responses saved.' };
}

export async function createWorkbook(_: ActionState, form: FormData): Promise<ActionState> {
  const session = demo ? null : await editorAccess();
  const parsed = workbookSchema.safeParse({ slug: form.get('slug'), title: form.get('title'), summary: form.get('summary') });
  if (!parsed.success) return error(parsed.error.issues[0].message);
  const course = field(form, 'kind') === 'course' ? courseSchema.safeParse({
    subtitle: field(form, 'subtitle'), collection: field(form, 'collection'), volume: field(form, 'volume'),
    durationDays: Number(field(form, 'durationDays')), difficulty: field(form, 'difficulty'),
  }) : null;
  if (course && !course.success) return error('Enter a subtitle, collection, volume, duration, and difficulty for the course.');
  const book = { ...parsed.data, sample: false, course: course?.data ?? null };
  if (session) {
    const existing = await session.client.rpc('editor_can_create_workbook', { book_slug: book.slug });
    if (existing.error) return error('Could not check the workbook URL.');
    if (!existing.data) return error('This workbook URL is already in use.');
    const result = await session.client.from('engine_workbooks').insert(book);
    if (result.error) return error(result.error.code === '23505' ? 'This workbook URL is already in use.' : 'Could not create the workbook.');
  } else {
    if ((await demoSnapshot()).products.some(product => product.slug === book.slug)) return error('This workbook URL is already in use.');
    const created = await changeDemoWorkbooks(state => {
      if (state.books.some(item => item.slug === book.slug)) return false;
      state.books.push(book);
      return true;
    });
    if (!created) return error('This workbook URL is already in use.');
  }
  revalidatePath('/content-editor');
  redirect('/content-editor?workbook=' + book.slug);
}

export async function saveModuleDraft(slug: string, id: string | null, version: number, content: ModuleContent): Promise<ActionState> {
  const session = demo ? null : await editorAccess();
  const parsed = moduleSchema.safeParse(content);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return error(issue.path.join(' · ') + ': ' + issue.message);
  }
  const moduleId = id ?? crypto.randomUUID();
  if (session) {
    const { client } = session;
    const book = await client.from('engine_workbooks').select('course').eq('slug', slug).maybeSingle();
    if (book.error || !book.data) return error('The workbook could not load.');
    if (Boolean(book.data.course) !== Boolean(parsed.data.courseLesson)) return error('Use the fields for this content type.');
    if (book.data.course) {
      const result = await client.rpc('save_course_builder_lesson', {
        book_slug: slug, lesson_id: moduleId, expected: version, lesson: parsed.data,
      });
      if (result.error) return error('Could not save the lesson draft.');
      if (!result.data) return error('The lesson or its module changed. Reload the editor and try again.');
    } else {
      const result = id
        ? await client.from('engine_module_drafts').update({ content: parsed.data, edit_version: version + 1 })
          .eq('id', id).eq('workbook_slug', slug).eq('edit_version', version).select('id').maybeSingle()
        : await client.from('engine_module_drafts').insert({ id: moduleId, workbook_slug: slug, content: parsed.data }).select('id').single();
      if (result.error) return error('Could not save the draft.');
      if (!result.data) return error(invalidVersion);
    }
  } else {
    const saved = await changeDemoWorkbooks(state => {
      const book = state.books.find(book => book.slug === slug);
      if (!book || Boolean(book.course) !== Boolean(parsed.data.courseLesson) || book.course_visibility === 'archived') return false;
      const groups = state.builders?.[slug]?.groups;
      if (groups && !groups.some(group => group.order === parsed.data.chapterOrder && group.title === parsed.data.chapter)) return false;
      if (!id) {
        state.modules.push({ id: moduleId, workbook_slug: slug, draft: parsed.data, edit_version: 1, published: null, revision: 0 });
        return true;
      }
      const found = state.modules.find(item => item.id === id && item.workbook_slug === slug && item.edit_version === version);
      if (!found) return false;
      found.draft = parsed.data;
      found.edit_version = version + 1;
      return true;
    });
    if (!saved) return error(invalidVersion);
  }
  revalidatePath('/content-editor');
  redirect('/content-editor?workbook=' + slug + '&module=' + moduleId + '&saved=1');
}

export async function publishModule(slug: string, id: string, version: number, _: ActionState): Promise<ActionState> {
  if (demo) {
    const saved = await changeDemoWorkbooks(state => {
      const item = state.modules.find(module => module.id === id && module.workbook_slug === slug);
      if (!item?.draft || item.edit_version !== version || state.books.some(book => book.slug === slug && book.course)) return false;
      item.published = item.draft;
      item.revision = version;
      return true;
    });
    if (!saved) return error(invalidVersion);
  } else {
    const { client } = await editorAccess();
    const result = await client.rpc('publish_workbook_module', { draft_id: id, expected_version: version });
    if (result.error) return error('Could not publish the saved draft.');
    if (!result.data) return error(invalidVersion);
  }
  revalidatePath('/content-editor');
  revalidatePath('/workbooks');
  revalidatePath('/workbooks/' + slug);
  return { message: 'Module published.' };
}

export async function importBeyondTheBox(): Promise<ActionState> {
  const { client } = await editorAccess();
  const { book, drafts } = beyondTheBoxDraft();
  const result = await client.rpc('import_workbook_course', {
    book,
    lessons: drafts.map(item => ({ id: item.id, content: item.draft })),
  });
  if (result.error) return error('Could not import the course draft.');
  if (!result.data) return error('This workbook URL is already in use.');
  const pricing = await client.from('course_commerce').insert({ slug: book.slug, ...beyondTheBoxCommerce });
  if (pricing.error) return error('Draft imported. Open its pricing settings to save the proposed prices and free lesson.');
  revalidatePath('/content-editor');
  redirect('/content-editor?workbook=' + book.slug);
}

export async function addBeyondTheBoxActivitiesToDraft(id: string, version: number): Promise<ActionState> {
  const { book, drafts } = beyondTheBoxDraft();
  const supplied = drafts.find(item => item.id === id)?.draft.courseLesson?.activities;
  if (!supplied?.length) return error('This lesson has no additional Beyond the Box activities.');
  const { books, modules } = await editorLibrary(book.slug);
  const target = books.find(item => item.slug === book.slug);
  const lesson = modules.find(item => item.id === id && item.workbook_slug === book.slug && item.edit_version === version);
  if (!target?.course || target.course_visibility === 'archived' || !lesson?.draft?.courseLesson) return error(invalidVersion);
  const courseLesson = lesson.draft.courseLesson;
  const activities = [...(courseLesson.activities ?? [])];
  for (const activity of supplied) if (!activities.some(item => item.id === activity.id)) activities.push(activity);
  return saveModuleDraft(book.slug, id, version, { ...lesson.draft, courseLesson: { ...courseLesson, activities } });
}
