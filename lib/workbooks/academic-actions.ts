'use server';

import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import type { ActionState } from '../actions';
import { beyondTheBoxBibliography } from '../../content/beyond-the-box';
import { academicBibliographySchema, academicFoundationsSchema, academicReferenceSchema, orderReferences, referenceKey, type AcademicFoundation, type AcademicReference } from './academic-schema';
import { beyondTheBoxDraft } from './course-draft';
import { editorAccess, editorLibrary } from './repository';
import { ordered, slugSchema } from './schema';

const error = (message: string): ActionState => ({ message, error: true });
const field = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export async function saveAcademicReference(id: string | null, _: ActionState, form: FormData): Promise<ActionState> {
  const { client } = await editorAccess();
  const optional = (name: string) => field(form, name) || undefined;
  const result = academicReferenceSchema.safeParse({
    id: id ?? randomUUID(),
    authors: field(form, 'authors').split(/\r?\n/).map(item => item.trim()).filter(Boolean),
    year: Number(field(form, 'year')),
    title: field(form, 'title'), kind: field(form, 'kind'), container: field(form, 'container'),
    edition: optional('edition'), editors: optional('editors'), publisher: optional('publisher'), pages: optional('pages'),
    volume: optional('volume'), issue: optional('issue'), doi: optional('doi'), url: optional('url'),
    evidence: field(form, 'evidence'), verifiedOn: optional('verifiedOn'), verificationSource: optional('verificationSource'),
    reviewRequired: form.has('reviewRequired'),
  });
  if (!result.success) return error(result.error.issues[0].message);
  const record = result.data;
  const saved = id
    ? await client.from('academic_reference_library').update({ record }).eq('id', id).select('id').maybeSingle()
    : await client.from('academic_reference_library').insert({ id: record.id, record }).select('id').single();
  if (saved.error?.code === '23505') return error('That DOI already exists in the library.');
  if (saved.error || !saved.data) return error('The reference could not be saved.');
  revalidatePath('/content-editor');
  return { message: 'Reference saved to the library.' };
}

export async function removeAcademicReference(id: string): Promise<ActionState> {
  const { client } = await editorAccess();
  const result = await client.from('academic_reference_library').delete().eq('id', id).select('id').maybeSingle();
  if (result.error || !result.data) return error('The library reference could not be removed.');
  revalidatePath('/content-editor');
  return { message: 'Removed from the library. Existing snapshots are available in their course drafts.' };
}

export async function addBeyondTheBoxReferences(): Promise<ActionState> {
  const { client } = await editorAccess();
  const { book, drafts } = beyondTheBoxDraft();
  const library = await editorLibrary(book.slug);
  const seed = await client.from('academic_reference_library')
    .upsert(beyondTheBoxBibliography.map(record => ({ id: record.id, record })), { onConflict: 'id', ignoreDuplicates: true });
  if (seed.error) return error('Could not add the bibliography. Check for duplicate DOIs in the library.');
  const changes = library.modules.flatMap(item => {
    if (item.workbook_slug !== book.slug || !item.draft?.courseLesson || item.draft.courseLesson.foundations?.length) return [];
    const foundations = drafts.find(source => source.id === item.id)?.draft.courseLesson?.foundations;
    return foundations?.length ? [{ id: item.id, version: item.edit_version, foundations }] : [];
  });
  if (changes.length) {
    const saved = await client.rpc('update_course_academics', { book_slug: book.slug, changes });
    if (saved.error || !saved.data) return error('The draft changed. Reload and try again.');
  }
  revalidatePath('/content-editor');
  revalidatePath('/course-references/' + book.slug);
  return { message: 'The bibliography is in the library and missing lesson foundations were added to the draft.' };
}

export async function assignAcademicReference(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  if (!slugSchema.safeParse(slug).success) return error('Course unavailable.');
  const { client } = await editorAccess();
  const remove = field(form, 'command') === 'remove';
  const reference = field(form, 'reference');
  const target = field(form, 'target');
  let source: AcademicReference | undefined;
  if (!remove) {
    const result = await client.from('academic_reference_library').select('record').eq('id', reference).maybeSingle();
    const parsed = academicReferenceSchema.safeParse(result.data?.record);
    if (!parsed.success) return error('Select a reference from the library.');
    source = parsed.data;
  }
  const library = await editorLibrary(slug);
  const lessons = ordered(library.modules.flatMap(item => item.workbook_slug === slug && item.draft?.courseLesson
    ? [{ ...item, content: item.draft }] : []));
  const title = field(form, 'concept');
  const note = field(form, 'note');
  if (!remove && target !== 'course' && (!title || !note)) return error('Enter a theory or concept and explain its relationship to the lesson.');
  const changes = lessons.flatMap<{ id: string; version: number | undefined; foundations?: AcademicFoundation[]; bibliography?: AcademicReference[] }>((lesson, index) => {
    const data = lesson.content.courseLesson!;
    const patch = { id: lesson.id, version: lesson.edit_version };
    if (target === 'course') {
      const old = (data.bibliography ?? []).filter(item => item.id !== reference && (!source || referenceKey(item) !== referenceKey(source)));
      if (index !== 0 && old.length === (data.bibliography?.length ?? 0)) return [];
      return [{ ...patch, bibliography: orderReferences(index === 0 && source ? [...old, source] : old) }];
    }
    if (target !== 'lesson:' + lesson.id && target !== 'module:' + lesson.content.chapterOrder) return [];
    const foundations = (data.foundations ?? []).flatMap(entry => {
      const references = entry.references.filter(item => item.id !== reference
        && (!source || entry.title !== title || referenceKey(item) !== referenceKey(source)));
      return references.length ? [{ ...entry, references }] : [];
    });
    if (source) {
      const group = foundations.find(entry => entry.title === title);
      if (group) {
        group.note = note;
        group.references = orderReferences([...group.references, source]);
      } else foundations.push({ title, note, references: [source] });
    }
    return [{ ...patch, foundations }];
  });
  if (!changes.length || changes.some(item => (item.foundations && !academicFoundationsSchema.safeParse(item.foundations).success) || (item.bibliography && !academicBibliographySchema.safeParse(item.bibliography).success))) {
    return error('Select a valid target and check the foundation text and source limits.');
  }
  const saved = await client.rpc('update_course_academics', { book_slug: slug, changes });
  if (saved.error || !saved.data) return error('The draft changed or could not be saved. Reload and try again.');
  revalidatePath('/content-editor');
  revalidatePath('/course-references/' + slug);
  return { message: 'Course draft references saved.' };
}
