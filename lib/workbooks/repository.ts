import { notFound } from 'next/navigation';
import { account } from '../data';
import { demo } from '../session';
import { readDemoWorkbooks } from './demo-store';
import { ordered, type ModuleContent, type ModuleProgress, type ModuleRecord, type WorkbookOffer, type WorkbookRecord } from './schema';

export async function editorAccess() {
  const session = await account();
  const { data, error } = await session.client.from('workbook_editor_accounts').select('user_id').eq('user_id', session.user.id).maybeSingle();
  if (error) throw new Error('Editor access could not be checked.');
  if (!data) notFound();
  return session;
}

export async function syncCourseReleases(client: NonNullable<Awaited<ReturnType<typeof account>>['client']>) {
  const { error } = await client.rpc('sync_course_releases');
  if (error) throw new Error('Scheduled course releases could not be checked.');
}

export async function workbookLibrary(): Promise<WorkbookOffer[]> {
  if (demo) {
    const { books, modules } = await readDemoWorkbooks();
    return books.filter(book => (!book.course || !book.course_visibility || book.course_visibility === 'available') && modules.some(item => item.workbook_slug === book.slug && item.published))
      .map(book => ({ ...book, requires_purchase: false, unlocked: true, owned: false, amount: book.demoPrice || null, currency: book.demoPrice ? 'usd' : null }));
  }
  const { client } = await account();
  await syncCourseReleases(client);
  const { data, error } = await client.rpc('workbook_storefront');
  if (error) throw new Error('The workbook library could not load.');
  const offers = ((data ?? []) as WorkbookOffer[]).filter(book => !book.sample);
  if (!offers.length) return offers;
  const { data: details, error: courseError } = await client.from('engine_workbooks')
    .select('slug,course').in('slug', offers.map(book => book.slug)).not('course', 'is', null);
  if (courseError) throw new Error('Course details could not load.');
  const courses = new Map(details?.map(book => [book.slug, book.course]));
  return offers.map(book => ({ ...book, course: courses.get(book.slug) }));
}

export async function publishedWorkbook(slug: string) {
  let book: WorkbookRecord | undefined;
  let modules: { id: string; content: ModuleContent; revision: number }[];
  let responses: ModuleProgress[];
  let fullAccess = true;
  if (demo) {
    const state = await readDemoWorkbooks();
    book = state.books.find(item => item.slug === slug);
    if (book?.course && book.course_visibility && book.course_visibility !== 'available') return null;
    modules = state.modules.flatMap(item => item.workbook_slug === slug && item.published
      ? [{ id: item.id, content: item.published, revision: item.revision }] : []);
    responses = state.progress;
  } else {
    const { client, user } = await account();
    await syncCourseReleases(client);
    const access = await client.rpc('engine_can_read_workbook', { book_slug: slug });
    if (access.error) throw new Error('Workbook access could not be checked.');
    fullAccess = access.data === true;
    if (!fullAccess) {
      const preview = await client.rpc('engine_has_course_preview', { book_slug: slug });
      if (preview.error) throw new Error('Workbook preview access could not be checked.');
      if (!preview.data) return null;
    }
    const { data, error } = await client.from('engine_workbooks')
      .select('slug,title,summary,sample,course,engine_modules!engine_modules_workbook_slug_fkey(id,content,revision)').eq('slug', slug).maybeSingle();
    if (error) throw new Error('The workbook could not load.');
    if (!data || data.sample) return null;
    book = data;
    modules = data.engine_modules;
    if (!fullAccess) {
      const offer = await client.rpc('course_public_offer', { book_slug: slug });
      if (offer.error) throw new Error('The workbook preview could not be loaded.');
      const allowed = new Set((offer.data?.lessons ?? []).filter((item: { free: boolean }) => item.free).map((item: { id: string }) => item.id));
      modules = modules.filter(item => allowed.has(item.id));
    }
    if (!modules.length) return null;
    const { data: rows, error: responseError } = await client.from('engine_progress')
      .select('module_id,revision,write_version,answers,completed,completed_at,updated_at').eq('user_id', user.id).in('module_id', modules.map(item => item.id));
    if (responseError) throw new Error('Saved workbook responses could not load.');
    responses = rows ?? [];
  }
  if (!book || !modules.length) return null;
  return {
    book, fullAccess,
    modules: ordered(modules).map(item => {
      const saved = responses.find(response => response.module_id === item.id);
      return { ...item, answers: saved?.answers ?? {}, writeVersion: saved?.write_version ?? (saved ? 1 : 0), updatedAt: saved?.updated_at, completedAt: saved?.completed_at ?? saved?.updated_at, completed: !!saved?.completed && saved.revision === item.revision };
    }),
  };
}

export async function editorLibrary(slug?: string) {
  if (demo) return readDemoWorkbooks();
  const { client } = await editorAccess();
  await syncCourseReleases(client);
  const booksQuery = client.from('engine_workbooks').select('slug,title,summary,sample,course,course_visibility').order('title');
  const [books, drafts, published] = await Promise.all([
    slug ? booksQuery.eq('slug', slug) : booksQuery,
    slug ? client.from('engine_module_drafts').select('id,workbook_slug,content,edit_version').eq('workbook_slug', slug) : null,
    slug ? client.from('engine_modules').select('id,content,revision').eq('workbook_slug', slug) : null,
  ]);
  if (books.error || drafts?.error || published?.error) throw new Error('The workbook editor could not load.');
  const liveById = new Map(published?.data?.map(item => [item.id, item]));
  const modules: ModuleRecord[] = (drafts?.data ?? []).map(draft => {
    const version = liveById.get(draft.id);
    return { id: draft.id, workbook_slug: draft.workbook_slug, draft: draft.content, edit_version: draft.edit_version,
      published: version?.content ?? null, revision: version?.revision ?? 0 };
  });
  return { books: (books.data ?? []) as WorkbookRecord[], modules };
}

export async function canEditWorkbooks() {
  if (demo) return true;
  const { client, user } = await account();
  const { data } = await client.from('workbook_editor_accounts').select('user_id').eq('user_id', user.id).maybeSingle();
  return !!data;
}

export async function completedEngineCounts() {
  const counts = { completedModules: 0, completedLessons: 0 };
  if (demo) {
    const { books, modules, progress } = await readDemoWorkbooks();
    for (const item of progress) {
      const unit = modules.find(module => module.id === item.module_id && module.published && module.revision === item.revision);
      if (!item.completed || !unit) continue;
      if (books.some(book => book.slug === unit.workbook_slug && book.course)) counts.completedLessons++;
      else counts.completedModules++;
    }
  } else {
    const { client, user } = await account();
    const { data, error } = await client.from('engine_progress')
      .select('revision,engine_modules!inner(revision,engine_workbooks!engine_modules_workbook_slug_fkey!inner(course))')
      .eq('user_id', user.id).eq('completed', true);
    if (error) throw new Error('Workbook progress could not load.');
    for (const item of data ?? []) {
      const unit = item.engine_modules as unknown as { revision: number; engine_workbooks: { course: unknown } };
      if (item.revision !== unit.revision) continue;
      if (unit.engine_workbooks.course) counts.completedLessons++;
      else counts.completedModules++;
    }
  }
  return counts;
}
