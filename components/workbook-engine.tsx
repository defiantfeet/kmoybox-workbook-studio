import { studioPath } from '../lib/studio-path';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Download } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { saveModuleResponses } from '../lib/workbooks/actions';
import type { publishedWorkbook } from '../lib/workbooks/repository';
import { StudioForm } from './forms';
import { Heading, Meter } from './studio';
import { CourseCover } from './course-cover';
import { FoundationReading, ReferencesLink } from './academic-references';
import { WorkbookBlocks } from './workbook-blocks';

type Workbook = NonNullable<Awaited<ReturnType<typeof publishedWorkbook>>>;

export function WorkbookEngine({ workbook, selected, previewHref }: { workbook: Workbook; selected?: string; previewHref?: string }) {
  const { book, modules } = workbook;
  const resume = [...modules].filter(item => !item.completed && item.updatedAt && Object.keys(item.answers).length)
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0]
    ?? modules.find(item => !item.completed) ?? modules[0];
  if (!selected && !previewHref) redirect('/workbooks/' + book.slug + '?module=' + resume.id);
  const active = selected ? modules.find(item => item.id === selected) : resume;
  if (!active) notFound();
  const course = book.course;
  const unit = course ? 'lesson' : 'module';
  const chapterGroups = Map.groupBy(modules, item => course ? item.content.chapterOrder : item.content.chapter);
  const finished = modules.filter(item => item.completed).length;
  const href = previewHref ? previewHref + '&preview=1&module=' : '/workbooks/' + book.slug + '?module=';
  const activityHref = course && !previewHref ? href + active.id + '&activity=' : undefined;
  const activeIndex = modules.findIndex(item => item.id === active.id);
  const previous = modules[activeIndex - 1];
  const next = modules[activeIndex + 1];

  return <>
    <Link href={previewHref ?? '/workbooks'} className="text-button back"><ArrowLeft size={16} aria-hidden /> {previewHref ? 'Back to Course Builder' : 'All workbooks'}</Link>
    {previewHref && <p className="eyebrow">Customer preview</p>}
    {book.sample && <p className="eyebrow workbook-sample">DEMONSTRATION WORKBOOK</p>}
    <Heading title={book.title} subtitle={course?.subtitle ?? book.summary} />
    <CourseCover coverId={course?.coverId} />
    {course?.category && <p className="muted">{course.category}</p>}
    {course && <p className="eyebrow">{course.collection} · Volume {course.volume} · {course.durationDays} days · {course.difficulty}</p>}
    <div className="panel progress-row">
      <p>{finished} of {modules.length} {unit === 'lesson' ? 'lessons' : 'modules'} complete</p>
      <Meter label={course ? 'Lesson completion' : 'Module completion'} percent={Math.round(finished / modules.length * 100)} />
      {!previewHref && workbook.fullAccess && book.slug === 'holiday-boundaries-toolkit' &&
        <a className="text-button" href={studioPath('/workbook-pdf/' + book.slug + '?edition=print')}>Download printable toolkit (PDF)</a>}
      {!previewHref && <a className="text-button"  href={studioPath('/workbook-pdf/' + book.slug)}><Download size={16} aria-hidden /> Download my responses (PDF)</a>}
    </div>
    <div className="module-layout">
      <nav className="panel module-outline" aria-label={course ? 'Course modules' : 'Workbook chapters'}>
        {course && <ReferencesLink slug={book.slug} preview={Boolean(previewHref)} />}
        {Array.from(chapterGroups, ([chapter, entries]) => <div key={chapter}>
          <h2>{entries[0].content.chapter}</h2>
          {course && <p className="muted">{entries.filter(item => item.completed).length} of {entries.length} lessons complete</p>}
          <ul>{entries.map(item => <li key={item.id}><Link aria-current={item.id === active.id ? 'page' : undefined} href={href + item.id}>
            {item.content.title}<small>{item.completed ? 'Complete' : Object.keys(item.answers).length ? 'In progress' : 'Ready to start'}</small>
          </Link></li>)}</ul>
        </div>)}
      </nav>
      <section className="panel form-panel module-reader" aria-labelledby="module-title">
        <p className="eyebrow">{active.content.chapter}</p>
        <h2 id="module-title">{active.content.title}</h2>
        {active.completed && <p className="module-complete">{course ? 'Lesson' : 'Module'} complete</p>}
        {previewHref ? <fieldset disabled aria-label="Read-only lesson preview"><WorkbookBlocks content={active.content} /></fieldset> : <StudioForm key={active.id + ':' + active.revision} action={saveModuleResponses.bind(null, book.slug, active.id, active.revision)} className="stack">
          <WorkbookBlocks content={active.content} answers={active.answers} activityHref={activityHref} />
          <div className="actions">
            <button type="submit" className="secondary" name="intent" value="save">Save responses</button>
            <button type="submit" className="primary" name="intent" value="complete">{active.completed ? 'Save and keep complete' : 'Complete ' + unit}</button>
          </div>
        </StudioForm>}
        {active.content.courseLesson?.foundations?.length ? <FoundationReading foundations={active.content.courseLesson.foundations}
          slug={book.slug} preview={Boolean(previewHref)} /> : null}
        <div className="module-travel">
          {previous && <Link className="text-button" href={href + previous.id}><ArrowLeft size={15} aria-hidden /> Previous {unit}</Link>}
          {next && <Link className="text-button" href={href + next.id}>Next {unit} <ArrowRight size={15} aria-hidden /></Link>}
        </div>
      </section>
    </div>
  </>;
}
