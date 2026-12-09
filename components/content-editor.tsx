import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createWorkbook, importBeyondTheBox, publishCourse, publishModule } from '../lib/workbooks/actions';
import { editorLibrary } from '../lib/workbooks/repository';
import { ordered, slugSchema } from '../lib/workbooks/schema';
import { StudioForm } from './forms';
import { ModuleEditor } from './module-editor';
import { contentEditorPath } from '../lib/becoming/content-catalog';
import { demo } from '../lib/session';
import { Heading } from './studio';

export async function ContentEditor({ query }: { query: { workbook?: string; module?: string; saved?: string } }) {
  const { books, modules } = await editorLibrary();
  const book = books.find(item => item.slug === query.workbook);
  if (query.workbook && !book) notFound();
  const drafts = ordered(modules.flatMap(item => item.workbook_slug === book?.slug && item.draft ? [{ ...item, content: item.draft }] : []));
  const selected = drafts.find(item => item.id === query.module);
  if (query.module && query.module !== 'new' && !selected) notFound();
  const course = book?.course;
  const groups = Map.groupBy(drafts, item => item.content.chapterOrder);
  const published = drafts.some(item => item.revision > 0);
  const unpublished = drafts.some(item => item.edit_version !== item.revision);
  const chapterTitles = [...new Set(drafts.map(item => item.content.chapter))];
  const lastLesson = course ? drafts.at(-1)?.content : undefined;
  const base = book ? '/content-editor?workbook=' + slugSchema.parse(book.slug) : '/content-editor';

  return <>
    <Heading title="Workbook content editor" subtitle="Create workbooks, build modules, and publish each module when it’s ready." />
    {!demo && <p><Link className="text-button" href={contentEditorPath}>Personal Growth Content Manager</Link></p>}
    {!book ? <div className="editor-layout">
      <section className="panel form-panel">
        <h2>Workbooks and courses</h2>
        <ul className="editor-list">{books.map(item => <li key={item.slug}><Link className="text-button" href={'/content-editor?workbook=' + item.slug}>{item.title}{item.course && ' · Course'}{item.sample && ' · Demo'}</Link></li>)}</ul>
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
      <div className="editor-layout">
        <section className="panel form-panel">
          <h2>{book.title}</h2>
          <p>{book.summary}</p>
          {book.sample && <p className="eyebrow">Demonstration workbook</p>}
          {course && <>
            <p>{course.subtitle}</p>
            <p className="muted">{course.collection} · Volume {course.volume} · {course.durationDays} days · {course.difficulty}</p>
            <p>{published ? 'Published' : 'Draft'} · {groups.size} {groups.size === 1 ? 'module' : 'modules'} · {drafts.length} {drafts.length === 1 ? 'lesson' : 'lessons'}</p>
          </>}
          {(course ? [...groups.values()] : [drafts]).map(entries => <div key={entries[0]?.content.chapterOrder ?? 'empty'}>
            {course && <h3>{entries[0].content.chapter}</h3>}
            <ul className="editor-list">{entries.map(item => <li key={item.id}>
              <Link className="text-button" aria-current={selected?.id === item.id ? 'page' : undefined} href={base + '&module=' + item.id}>{item.content.title}</Link>
              <small>{item.revision === 0 ? 'Draft' : item.revision === item.edit_version ? 'Published' : 'Unpublished changes'}</small>
            </li>)}</ul>
          </div>)}
          <Link className="primary" href={base + '&module=new'}>{course ? 'New lesson' : 'New module'}</Link>
          {course && drafts.length > 0 && <StudioForm action={publishCourse.bind(null, book.slug,
            Object.fromEntries(drafts.map(item => [item.id, item.edit_version!])))}>
            <button className="secondary" disabled={!unpublished}>Publish course drafts</button>
          </StudioForm>}
          {published && <p><Link className="text-button" href={'/workbooks/' + book.slug}>Open published {course ? 'course' : 'workbook'}</Link></p>}
        </section>
        {query.module && <section className="panel form-panel" aria-labelledby="module-editor-title">
          <h2 id="module-editor-title">{course ? (selected ? 'Edit lesson' : 'Create a lesson') : (selected ? 'Edit module' : 'Create a module')}</h2>
          {query.saved === '1' && selected && <p role="status" className="feedback">Draft saved.</p>}
          <datalist id="workbook-chapters">{chapterTitles.map(title => <option key={title} value={title} />)}</datalist>
          <ModuleEditor key={(selected?.id ?? 'new') + ':' + (selected?.edit_version ?? 0)}
            course={!!course} slug={book.slug} id={selected?.id ?? null} version={selected?.edit_version ?? 0}
            initial={selected?.content ?? {
              format: 1, title: '', chapter: lastLesson?.chapter ?? '', chapterOrder: lastLesson?.chapterOrder ?? 1,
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
      </div>
    </>}
  </>;
}
