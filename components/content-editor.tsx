import Link from 'next/link';
import { notFound } from 'next/navigation';
import { addBeyondTheBoxActivitiesToDraft, createWorkbook, importBeyondTheBox, publishModule } from '../lib/workbooks/actions';
import { editorLibrary } from '../lib/workbooks/repository';
import { ordered, slugSchema } from '../lib/workbooks/schema';
import { StudioForm } from './forms';
import { ModuleEditor } from './module-editor';
import { contentEditorPath } from '../lib/becoming/content-catalog';
import { demo } from '../lib/session';
import { Heading } from './studio';
import { courseBuilder } from '../lib/workbooks/course-builder-data';
import { AcademicReferenceEditor } from './academic-reference-editor';
import { CourseCommerceEditor } from './course-commerce-editor';
import { CourseBuilderControls, CourseOutline } from './course-builder';
import { beyondTheBoxDraft } from '../lib/workbooks/course-draft';
import { WorkbookEngine } from './workbook-engine';

export async function ContentEditor({ query }: { query: { workbook?: string; module?: string; saved?: string; chapter?: string; preview?: string } }) {
  const library = await editorLibrary(query.workbook);
  const { books, modules } = library;
  const book = books.find(item => item.slug === query.workbook);
  if (query.workbook && !book) notFound();
  const drafts = ordered(modules.flatMap(item => item.workbook_slug === book?.slug && item.draft ? [{ ...item, content: item.draft }] : []));
  const selected = drafts.find(item => item.id === query.module);
  if (query.module && query.module !== 'new' && !selected) notFound();
  const builder = book?.course ? await courseBuilder(book.slug, library) : null;
  const course = builder?.settings.course;
  const groups = builder?.groups;
  const published = drafts.some(item => item.revision > 0);
  const chapterTitles = [...new Set(drafts.map(item => item.content.chapter))];
  const chosenGroup = groups?.find(group => group.order === Number(query.chapter));
  const lastLesson = course ? drafts.filter(item => !chosenGroup || item.content.chapterOrder === chosenGroup.order).at(-1)?.content : undefined;
  const configuredActivities = book?.slug === 'beyond-the-box' && selected
    ? beyondTheBoxDraft().drafts.find(item => item.id === selected.id)?.draft.courseLesson?.activities
    : undefined;
  const missingActivities = configuredActivities?.some(activity => !selected?.content.courseLesson?.activities?.some(item => item.id === activity.id));
  const archived = book?.course_visibility === 'archived';
  const base = book ? '/content-editor?workbook=' + slugSchema.parse(book.slug) : '/content-editor';

  if (query.preview === '1') {
    if (!builder || !builder.lessons.length) notFound();
    return <WorkbookEngine previewHref={base} selected={query.module} workbook={{
      book: { ...builder.book, ...builder.settings, sample: false }, fullAccess: true,
      modules: builder.lessons.map(item => ({ id: item.id, content: item.content, revision: item.edit_version, answers: {}, writeVersion: 0, completed: false, updatedAt: undefined, completedAt: undefined })),
    }} />;
  }

  return <>
    <Heading title="Workbook content editor" subtitle="Create workbooks, build modules, and publish each module when it’s ready." />
    {!demo && <p><Link className="text-button" href={contentEditorPath}>Personal Growth Content Manager</Link></p>}
    {!book ? <div className="editor-layout">
      <section className="panel form-panel">
        <h2>Workbooks and courses</h2>
        <ul className="editor-list">{books.map(item => <li key={item.slug}><Link className="text-button" href={'/content-editor?workbook=' + item.slug}>{item.title}{item.course && ' · Course'}{item.course_visibility === 'archived' && ' · Archived'}{item.sample && ' · Demo'}</Link></li>)}</ul>
      </section>
      <section className="panel form-panel">
        <h2>Create a workbook</h2>
        <StudioForm action={createWorkbook} className="stack">
          <label>Workbook title<input name="title" required maxLength={120} /></label>
          <label>Workbook URL name<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={64} placeholder="my-new-workbook" required /></label>
          <label>Description<textarea name="summary" required maxLength={500} rows={3} /></label>
          <button className="primary">Create workbook</button>
        </StudioForm>
        <details className="stack">
          <summary>Create a course</summary>
          <StudioForm action={createWorkbook} className="stack">
            <input type="hidden" name="kind" value="course" />
            <label>Course title<input name="title" required maxLength={120} /></label>
            <label>Course URL name<input name="slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={64} required /></label>
            <label>Description<textarea name="summary" required maxLength={500} rows={3} /></label>
            <label>Subtitle<input name="subtitle" required maxLength={160} /></label>
            <label>Collection<input name="collection" required maxLength={120} /></label>
            <label>Volume<input name="volume" required maxLength={20} /></label>
            <label>Duration in days<input name="durationDays" type="number" min={1} max={999} required /></label>
            <label>Difficulty<select name="difficulty"><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></label>
            <button className="primary">Create course</button>
          </StudioForm>
        </details>
        {!demo && !books.some(item => item.slug === 'beyond-the-box') && <StudioForm action={importBeyondTheBox}>
          <button className="secondary">Import Beyond the Box draft</button>
        </StudioForm>}
      </section>
    </div> : <>
      <Link className="text-button back" href="/content-editor">All editor workbooks and courses</Link>
      <div className={builder ? 'editor-layout course-builder-grid' : 'editor-layout'}>
        <div className="stack"><section className="panel form-panel">
          <h2>{builder?.settings.title ?? book.title}</h2>
          <p>{builder?.settings.summary ?? book.summary}</p>
          {book.sample && <p className="eyebrow">Demonstration workbook</p>}
          {course && groups && <>
            <p>{builder?.settings.course.subtitle ?? course.subtitle}</p>
            <p className="muted">{course.collection} · Volume {course.volume} · {course.durationDays} days · {course.difficulty}</p>
            <p>{archived ? 'Archived' : book.course_visibility === 'unpublished' ? 'Unpublished' : published ? 'Published' : 'Draft'} · {groups.length} {groups.length === 1 ? 'module' : 'modules'} · {drafts.length} {drafts.length === 1 ? 'lesson' : 'lessons'}</p>
          </>}
          {builder ? <CourseOutline data={builder} base={base} selected={selected?.id} /> : [drafts].map(entries => <div key={entries[0]?.content.chapterOrder ?? 'empty'}>
            <ul className="editor-list">{entries.map(item => <li key={item.id}>
              <Link className="text-button" aria-current={selected?.id === item.id ? 'page' : undefined} href={base + '&module=' + item.id}>{item.content.title}</Link>
              <small>{item.revision === 0 ? 'Draft' : item.revision === item.edit_version ? 'Published' : 'Unpublished changes'}</small>
            </li>)}</ul>
          </div>)}
          {!archived && <Link className="primary" href={base + '&module=new'}>{course ? 'New lesson' : 'New module'}</Link>}
          {published && !archived && book.course_visibility !== 'unpublished' && <p><Link className="text-button" href={'/workbooks/' + book.slug + (course ? '?module=' + drafts.find(item => item.revision > 0)?.id : '')}>Open published {course ? 'course' : 'workbook'}</Link></p>}
        </section>
        </div>
        <div className="stack">
        {course && !query.module && <AcademicReferenceEditor slug={book.slug} lessons={drafts} />}
        {course && !query.module && <CourseCommerceEditor slug={book.slug} lessons={drafts} />}
        {query.module && !archived && <section className="panel form-panel" aria-labelledby="module-editor-title">
          <h2 id="module-editor-title">{course ? (selected ? 'Edit lesson' : 'Create a lesson') : (selected ? 'Edit module' : 'Create a module')}</h2>
          {query.saved === '1' && selected && <p role="status" className="feedback">Draft saved.</p>}
          <datalist id="workbook-chapters">{chapterTitles.map(title => <option key={title} value={title} />)}</datalist>
          {selected?.edit_version && missingActivities && <StudioForm action={addBeyondTheBoxActivitiesToDraft.bind(null, selected.id, selected.edit_version)}>
            <button className="secondary">Add Beyond the Box activities to lesson draft</button>
          </StudioForm>}
          <ModuleEditor key={(selected?.id ?? 'new') + ':' + (selected?.edit_version ?? 0)}
            course={!!course} groups={groups} slug={book.slug} id={selected?.id ?? null} version={selected?.edit_version ?? 0}
            initial={selected?.content ?? {
              format: 1, title: '', chapter: chosenGroup?.title ?? lastLesson?.chapter ?? groups?.[0]?.title ?? '', chapterOrder: chosenGroup?.order ?? lastLesson?.chapterOrder ?? groups?.[0]?.order ?? 1,
              order: Math.min(999, (lastLesson?.order ?? 0) + 1),
              blocks: course ? [
                { id: crypto.randomUUID(), kind: 'lesson', body: '' },
                { id: crypto.randomUUID(), kind: 'reflection', prompt: '', guided: true },
                { id: crypto.randomUUID(), kind: 'reflection', prompt: '' },
                { id: crypto.randomUUID(), kind: 'goal', prompt: '' },
              ] : [],
              courseLesson: course ? { objective: '', durationMinutes: 15, growthTool: '', affirmation: '' } : undefined }} />
          {!course && selected?.edit_version && selected.edit_version !== selected.revision && <section className="editor-preview">
            <h3>Publish module</h3>
            <p className="muted">Publishing uses the last saved draft and makes it visible in the workbook.</p>
            <StudioForm action={publishModule.bind(null, book.slug, selected.id, selected.edit_version)}>
              <button className="primary">Publish saved draft</button>
            </StudioForm>
          </section>}
        </section>}
        {builder && <CourseBuilderControls data={builder} base={base} />}
        </div>
      </div>
    </>}
  </>;
}
