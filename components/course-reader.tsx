import Link from 'next/link';
import { ArrowLeft, ArrowRight, Download } from 'lucide-react';
import { notFound } from 'next/navigation';
import { studioPath } from '../lib/studio-path';
import type { publishedWorkbook } from '../lib/workbooks/repository';
import type { CourseOutlineLesson } from '../lib/workbooks/course-learning';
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
  return <div className="stack">{items.map(item => <details key={item.scope} className="course-inline-activity">
    <summary>Practice {item.activity.title} here</summary>
    {item.available ? <GrowthContentContext items={item.resources}>
      <CourseExercise key={item.scope + '/' + lesson.revision}
        target={{ slug: workbook.book.slug, lessonId: lesson.id, key: item.activity.key, revision: lesson.revision }}
        fields={item.activity.fields} initial={item.initial} initialVersion={item.version} recoveryKey={item.recoveryKey} tool={item.activity.tool} assessment={item.activity.assessment}
        initialCompleted={item.completed} initialAssessmentCount={item.assessmentCount} />
    </GrowthContentContext> : <p className="muted">This exercise is currently unavailable.</p>}
  </details>)}</div>;
}

export function CourseReader({ workbook, selected }: { workbook: Workbook; selected: string }) {
  const { book, modules } = workbook;
  const outline = outlineFor(workbook);
  const index = modules.findIndex(item => item.id === selected);
  const lesson = modules[index];
  const unit = outline.find(item => item.id === selected);
  if (!lesson || !unit) notFound();
  const required = outline.filter(item => item.required !== false);
  const done = required.filter(item => item.completed).length;
  const path = coursePath(book.slug);
  const previous = modules[index - 1];
  const next = modules[index + 1];
  const lessonPath = path + '?module=';
  const completion = path + '?completion=1';
  return <div className="course-experience stack">
    <div className="actions">
      <Link href="/my-workbooks" prefetch={false} className="text-button"><ArrowLeft size={16} aria-hidden /> My Workbooks</Link>
      <Link href={path + '?overview=1'} className="text-button">Course overview</Link>
    </div>
    <CourseBanner book={book}>
      <p>{done} of {required.length} {required.length === 1 ? 'lesson' : 'lessons'} complete{required.length !== outline.length && ' · Required lessons only'}</p>
      <Meter label="Lesson completion" percent={coursePercentage(done, outline.length)} />
      <div className="actions">
        <a className="text-button" href="#module-title">Jump to lesson</a>
        <Link className="text-button" href={completion}>View course progress</Link>
        <a className="text-button" href={studioPath('/workbook-pdf/' + book.slug)}><Download size={16} aria-hidden /> Download lesson responses (PDF)</a>
      </div>
    </CourseBanner>
    <div className="course-reader-grid">
      <nav aria-label="Course modules"><CourseCurriculum lessons={outline} path={path} selected={selected} progress /></nav>
      <section className="panel form-panel module-reader" aria-labelledby="module-title">
        <p className="eyebrow">{unit.chapter} · Lesson {index + 1} of {outline.length}{unit.required === false && ' · Optional'}</p>
        <h2 id="module-title" tabIndex={-1}>{unit.title}</h2>
        <p className="muted">Your lesson and reflection responses are private.</p>
        <CourseLessonForm key={lesson.id + ':' + lesson.revision} slug={book.slug} lesson={lesson.id}
          revision={lesson.revision} version={lesson.writeVersion} initialComplete={lesson.completed}
          reflectionIds={lesson.content.blocks.flatMap(block => block.kind === 'reflection' && !block.guided ? [block.id] : [])}
          nextHref={next ? lessonPath + next.id : completion}>
          <WorkbookBlocks content={lesson.content} answers={lesson.answers} activityHref={lessonPath + lesson.id + '&activity='}
            embedded={<EmbeddedActivities workbook={workbook} lesson={lesson} />} />
        </CourseLessonForm>
        <div className="module-travel">
          {previous && <Link className="text-button" href={lessonPath + previous.id}><ArrowLeft size={15} aria-hidden /> Previous lesson</Link>}
          {next ? <Link className="text-button" href={lessonPath + next.id}>Next lesson <ArrowRight size={15} aria-hidden /></Link> :
            <Link className="text-button" href={completion}>View course progress <ArrowRight size={15} aria-hidden /></Link>}
        </div>
      </section>
    </div>
  </div>;
}
