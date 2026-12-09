import Link from 'next/link';
import { ArrowLeft, ArrowRight, Download } from 'lucide-react';
import { notFound } from 'next/navigation';
import { studioPath } from '../lib/studio-path';
import type { publishedWorkbook } from '../lib/workbooks/repository';
import type { CourseOutlineLesson } from '../lib/workbooks/course-learning';
import { growthPlanKey } from '../lib/workbooks/growth-plan';
import { identityReflectionHref, identityReflectionIds, identityReflectionJournal, identityReflectionPhase } from '../lib/workbooks/identity-reflection';
import { FoundationReading, ReferencesLink } from './academic-references';
import { CourseConversionEvent } from './course-conversion-events';
import type { CourseOffer } from '../lib/workbooks/commerce';
import { loadCourseExercises } from '../lib/workbooks/course-exercise-data';
import { CourseExercise } from './course-exercise';
import { GrowthContentContext } from './growth-content-context';
import { CourseBanner, CourseCurriculum, coursePath, coursePercentage } from './course-learning';
import { CourseLessonForm } from './course-lesson-form';
import { Meter } from './studio';
import { WorkbookBlocks } from './workbook-blocks';

type Workbook = NonNullable<Awaited<ReturnType<typeof publishedWorkbook>>>;

export function outlineFor(workbook: Workbook): CourseOutlineLesson[] {
  return workbook.modules.flatMap(item => item.content.courseLesson ? [{
    id: item.id, chapter: item.content.chapter, chapter_order: item.content.chapterOrder, lesson_order: item.content.order,
    title: item.content.title, objective: item.content.courseLesson.objective, minutes: item.content.courseLesson.durationMinutes,
    required: item.content.courseLesson.required !== false, completed: item.completed, started: Object.keys(item.answers).length > 0,
  }] : []);
}

export function resumeCourse(workbook: Workbook, last?: string | null) {
  return workbook.modules.find(item => item.id === last)
    ?? [...workbook.modules].filter(item => !item.completed && item.updatedAt && Object.keys(item.answers).length)
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0]
    ?? workbook.modules.find(item => !item.completed) ?? workbook.modules[0];
}

async function EmbeddedActivities({ workbook, lesson }: { workbook: Workbook; lesson: Workbook['modules'][number] }) {
  const items = await loadCourseExercises(workbook, lesson.id);
  return <div className="stack">{items.filter(item => !identityReflectionPhase(workbook.book.slug, item.activity.key)
    && item.activity.key !== 'custom:' + identityReflectionJournal.id && item.activity.key !== growthPlanKey).map(item => <details key={item.scope} className="course-inline-activity">
    <summary>Practice {item.activity.title} here</summary>
    {item.available ? <GrowthContentContext items={item.resources}>
      <CourseExercise key={item.scope + '/' + lesson.revision}
        target={{ slug: workbook.book.slug, lessonId: lesson.id, key: item.activity.key, revision: lesson.revision }}
        fields={item.activity.fields} initial={item.initial} initialVersion={item.version} recoveryKey={item.recoveryKey} tool={item.activity.tool} assessment={item.activity.assessment}
        initialCompleted={item.completed} initialAssessmentCount={item.assessmentCount} />
    </GrowthContentContext> : <p className="muted">This exercise is currently unavailable.</p>}
  </details>)}</div>;
}

export function CourseReader({ workbook, selected, offer }: { workbook: Workbook; selected: string; offer?: CourseOffer | null }) {
  const { book, modules } = workbook;
  const available = outlineFor(workbook);
  const outline = offer?.lessons.map(unit => ({
    ...unit, ...available.find(item => item.id === unit.id), locked: !workbook.fullAccess && !unit.free,
  })) ?? available;
  const index = modules.findIndex(item => item.id === selected);
  const lesson = modules[index];
  const unit = outline.find(item => item.id === selected);
  if (!lesson || !unit) notFound();
  const required = outline.filter(item => item.required !== false);
  const done = required.filter(item => item.completed).length;
  const path = coursePath(book.slug);
  const position = outline.findIndex(item => item.id === selected);
  const previous = outline[position - 1];
  const next = outline[position + 1];
  const lessonPath = path + '?module=';
  const completion = path + '?completion=1';
  const identityActivities = book.slug === 'beyond-the-box' ? lesson.content.courseLesson?.activities : undefined;
  const initialAssessment = identityActivities?.some(item => item.id === identityReflectionIds.initial) ? identityReflectionHref(lesson.id, 'initial') : undefined;
  const finalAssessment = identityActivities?.some(item => item.id === identityReflectionIds.final) ? identityReflectionHref(lesson.id, 'final') : undefined;
  const completionTarget = !workbook.fullAccess && (!next || next.locked) ? path + '?upgrade=1' : completion;
  return <div className="course-experience stack">
    {!workbook.fullAccess && <CourseConversionEvent slug={book.slug} kind="free_lesson_start" />}
    <div className="actions">
      <Link href="/my-workbooks" prefetch={false} className="text-button"><ArrowLeft size={16} aria-hidden /> My Workbooks</Link>
      <Link href={path + '?overview=1'} className="text-button">Course overview</Link>
    </div>
    <CourseBanner book={book}>
      <p>{done} of {required.length} {required.length === 1 ? 'lesson' : 'lessons'} complete{required.length !== outline.length && ' · Required lessons only'}</p>
      <Meter label="Lesson completion" percent={coursePercentage(done, required.length)} />
      <div className="actions">
        <a className="text-button" href="#module-title">Jump to lesson</a>
        <Link className="text-button" href={completion}>View course progress</Link>
        <a className="text-button" href={studioPath('/workbook-pdf/' + book.slug)}><Download size={16} aria-hidden /> Download lesson responses (PDF)</a>
      </div>
    </CourseBanner>
    <div className="course-reader-grid">
      <nav className="stack" aria-label="Course modules"><CourseCurriculum lessons={outline} path={path} selected={selected} progress /><ReferencesLink slug={book.slug} /></nav>
      <section className="panel form-panel module-reader" aria-labelledby="module-title">
        <p className="eyebrow">{unit.chapter} · Lesson {position + 1} of {outline.length}{unit.required === false && ' · Optional'}</p>
        <h2 id="module-title" tabIndex={-1}>{unit.title}</h2>
        <p className="muted">Your lesson and reflection responses are private.</p>
        {initialAssessment && <Link className="secondary" href={initialAssessment}>Open optional initial assessment</Link>}
        <CourseLessonForm key={lesson.id + ':' + lesson.revision} slug={book.slug} lesson={lesson.id}
          revision={lesson.revision} version={lesson.writeVersion} initialComplete={lesson.completed}
          reflectionIds={lesson.content.blocks.flatMap(block => block.kind === 'reflection' && !block.guided ? [block.id] : [])}
          onCompleteHref={!workbook.fullAccess && (!next || next.locked) ? completionTarget : undefined}
          nextHref={next && !next.locked ? lessonPath + next.id : finalAssessment ?? completionTarget}>
          <WorkbookBlocks content={lesson.content} answers={lesson.answers} activityHref={lessonPath + lesson.id + '&activity='}
            excludeActivities={book.slug === 'beyond-the-box' ? [identityReflectionIds.initial, identityReflectionIds.final, identityReflectionJournal.id].map(id => 'custom:' + id) : []}
            embedded={<EmbeddedActivities workbook={workbook} lesson={lesson} />} />
        </CourseLessonForm>
        {lesson.content.courseLesson?.foundations?.length ? <FoundationReading
          foundations={lesson.content.courseLesson.foundations} slug={book.slug} /> : null}
        <div className="module-travel">
          {finalAssessment && lesson.completed && <Link className="secondary" href={finalAssessment}>Open optional final assessment</Link>}
          {previous && !previous.locked && <Link className="text-button" href={lessonPath + previous.id}><ArrowLeft size={15} aria-hidden /> Previous lesson</Link>}
          {next && !next.locked ? <Link className="text-button" href={lessonPath + next.id}>Next lesson <ArrowRight size={15} aria-hidden /></Link> :
            <Link className="text-button" href={completionTarget}>{workbook.fullAccess ? 'View course progress' : 'Unlock the full workbook'} <ArrowRight size={15} aria-hidden /></Link>}
        </div>
      </section>
    </div>
  </div>;
}
