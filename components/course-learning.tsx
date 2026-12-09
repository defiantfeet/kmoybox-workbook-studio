import Link from 'next/link';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, Lock } from 'lucide-react';
import { ReferencesLink } from './academic-references';
import { certificateEligible, certificatePdfPath } from '../lib/workbooks/course-certificate';
import { studioPath } from '../lib/studio-path';
import type { CourseOutlineLesson, CourseProgress } from '../lib/workbooks/course-learning';
import type { WorkbookOffer, WorkbookRecord } from '../lib/workbooks/schema';
import { enrollCourse } from '../lib/workbooks/course-learning-actions';
import { startWorkbookCheckout } from '../lib/payments/actions';
import { Heading, Meter } from './studio';
import { StudioForm } from './forms';
import { CourseCover } from './course-cover';

const completionDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/Los_Angeles' });

export function coursePath(slug: string) { return '/workbooks/' + slug; }

export function coursePercentage(done: number, total: number) {
  return total ? Math.round(done / total * 100) : 0;
}

type GroupedOutline = Map<number, CourseOutlineLesson[]>;

export function CourseCurriculum({ lessons, path, selected, title = 'Course curriculum', progress = false }: {
  lessons: CourseOutlineLesson[]; path?: string; selected?: string; title?: string; progress?: boolean;
}) {
  const groups: GroupedOutline = Map.groupBy(lessons, lesson => lesson.chapter_order);
  return <section className="course-curriculum stack" aria-label={title}>
    <h2>{title}</h2>
    {Array.from(groups, ([order, items], index) => {
      const done = items.filter(item => item.completed).length;
      return <details className="panel course-module" key={order}
        open={selected ? items.some(item => item.id === selected) : index === 0}>
        <summary>
          <span className="course-module-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
          <span><strong>{items[0].chapter}</strong><small>{progress ? done + ' of ' + items.length + ' complete' : items.length + (items.length === 1 ? ' lesson' : ' lessons')}</small></span>
          <ChevronDown size={19} aria-hidden />
        </summary>
        <ul>{items.map(item => <li key={item.id}>
          {item.locked ? <div className="course-outline-row">
            <span className="course-lesson-icon"><Lock size={13} aria-hidden /></span>
            <span><strong>{item.title}</strong><small>Locked · {item.objective}</small></span>
          </div> : path ? <Link className="course-outline-row" href={path + '?module=' + item.id} aria-current={item.id === selected ? 'page' : undefined}>
            <span className="course-lesson-icon" data-complete={item.completed || undefined} aria-hidden>{item.completed ? <Check size={13} /> : <BookOpen size={13} />}</span>
            <span><strong>{item.title}</strong><small>{item.completed ? 'Complete' : item.started ? 'In progress' : 'Ready to start'}{item.required === false && ' · Optional'}</small></span>
          </Link> : <div className="course-outline-row"><span><strong>{item.title}</strong><small>{item.minutes} min{item.required === false && ' · Optional'}</small></span></div>}
        </li>)}</ul>
      </details>;
    })}
  </section>;
}

export function CourseBanner({ book, children, cover = false }: {
  book: WorkbookRecord; children?: React.ReactNode; cover?: boolean;
}) {
  return <header className={'panel course-banner' + (cover ? ' course-banner-with-cover' : '')}>
    <div className="course-banner-copy">
      <p className="eyebrow">{book.course?.collection}{book.course?.category && ' · ' + book.course.category}</p>
      <h1>{book.title}</h1>
      {book.course?.subtitle && <p className="course-subtitle">{book.course.subtitle}</p>}
      {children}
    </div>
    {cover && <CourseCover coverId={book.course?.coverId} fallback eager />}
  </header>;
}

export function CourseLanding({ book, outline, enrolled }: {
  book: WorkbookOffer; outline: CourseOutlineLesson[]; enrolled?: CourseProgress;
}) {
  const path = coursePath(book.slug);
  const continuePath = enrolled?.last_lesson_id && outline.some(item => item.id === enrolled.last_lesson_id)
    ? path + '?module=' + enrolled.last_lesson_id : path + '?learn=1';
  return <div className="course-experience stack">
    <Link href="/workbooks" className="text-button back"><ArrowLeft size={16} aria-hidden /> All workbooks</Link>
    <CourseBanner book={book} cover>
      <ReferencesLink slug={book.slug} />
      <p>{book.summary}</p>
      <p className="course-facts">{book.course?.durationDays} days · {outline.length} lessons · {book.course?.difficulty} · Self-paced</p>
      {enrolled ? <div className="actions">
        <Link className="primary" href={continuePath}>{enrolled.lesson_count > 0 && enrolled.completed_count === enrolled.lesson_count ? 'Revisit course' : 'Continue course'} <ArrowRight size={16} aria-hidden /></Link>
        <Link className="secondary" href={path + '?completion=1'}>View progress</Link>
      </div> : book.unlocked ? <StudioForm action={enrollCourse.bind(null, book.slug)}>
        <button className="primary">Enroll in course <ArrowRight size={16} aria-hidden /></button>
      </StudioForm> : book.amount != null && book.currency ? <StudioForm action={startWorkbookCheckout.bind(null, book.slug)}>
        <button className="primary">Enroll with Stripe Test Checkout · {new Intl.NumberFormat('en-US', {
          style: 'currency', currency: book.currency,
        }).format(book.amount / 100)}</button>
      </StudioForm> : <p>Enrollment is currently unavailable.</p>}
    </CourseBanner>
    <div className="course-landing-grid">
      <CourseCurriculum lessons={outline} path={enrolled ? path : undefined} progress={Boolean(enrolled)} />
      <section className="panel form-panel stack" aria-labelledby="course-objectives">
        <h2 id="course-objectives">Learning objectives</h2>
        <ul className="course-objectives-list">{outline.map(item => <li key={item.id}>{item.objective}</li>)}</ul>
      </section>
    </div>
  </div>;
}

export function CourseCompletion({ book, lessons, resume, completedAt, finalAssessment, plan, displayName }: { book: WorkbookRecord; lessons: CourseOutlineLesson[]; resume: string; completedAt?: string | null; finalAssessment?: string; plan?: string; displayName?: string }) {
  const required = lessons.filter(item => item.required !== false);
  const finished = required.filter(item => item.completed).length;
  const complete = required.length > 0 && finished === required.length;
  const path = coursePath(book.slug);
  return <div className="course-experience stack">
    <Link href="/my-workbooks" prefetch={false} className="text-button back"><ArrowLeft size={16} aria-hidden /> My Workbooks</Link>
    <CourseBanner book={book}>
      <h2>{complete ? 'Course complete' : 'Course progress'}</h2>
      <ReferencesLink slug={book.slug} />
      <p>{finished} of {required.length} {required.length === 1 ? 'lesson' : 'lessons'} complete{required.length !== lessons.length && ' · Required lessons only'}</p>
      <Meter label="Course completion" percent={coursePercentage(finished, required.length)} />
      {complete && completedAt && <p>Completed <time dateTime={completedAt}>{completionDate.format(new Date(completedAt))}</time></p>}
      <Link className="primary" href={path + '?module=' + resume}>{complete ? 'Revisit your lessons' : 'Continue learning'} <ArrowRight size={16} aria-hidden /></Link>
    </CourseBanner>
    {certificateEligible(book.slug, required.length, finished) && completedAt && <section className="panel form-panel stack">
      <h3>Certificate of Completion</h3>
      {displayName?.trim()
        ? <a className="secondary" href={studioPath(certificatePdfPath(book.slug))}>Download your certificate PDF</a>
        : <Link className="secondary" href="/account">Set your display name to download your certificate</Link>}
    </section>}
    {plan && <section className="panel form-panel stack">
      <h3>90-Day Personal Growth Plan</h3>
      <Link className="secondary" href={plan}>Open your 90-day growth plan</Link>
    </section>}
    {finalAssessment && <section className="panel form-panel stack">
      <h3>Your Identity Reflection</h3>
      <Link className="secondary" href={finalAssessment}>Open optional final assessment</Link>
    </section>}
    <CourseCurriculum lessons={lessons} progress path={path} />
  </div>;
}

export function MyWorkbooks({ courses }: { courses: (CourseProgress & { book: WorkbookOffer })[] }) {
  return <>
    <Heading title="My Workbooks" subtitle="Continue your enrolled courses and revisit completed lessons at your own pace." />
    <div className="actions"><Link className="secondary" href="/workbooks">Browse workbooks</Link><Link className="text-button" href="/library">My Library</Link></div>
    <section className="dashboard-section" aria-labelledby="enrolled-courses">
      <div className="section-head"><h2 id="enrolled-courses">Enrolled courses</h2></div>
      {!courses.length ? <p className="panel empty">Your courses will appear here after you enroll.</p> : <div className="product-grid course-dashboard-grid">
        {courses.map(({ book, lesson_count: total, completed_count: done, last_lesson_id: last, completed_at: completedAt }) => {
          const path = coursePath(book.slug);
          const complete = book.unlocked && total > 0 && done === total;
          const label = !book.unlocked ? 'Resume lesson' : complete ? 'Revisit course' : last || done ? 'Resume course' : 'Start course';
          return <article className="panel form-panel stack" key={book.slug}>
            <CourseCover coverId={book.course?.coverId} fallback />
            <h3>{book.title}</h3>
            {!book.unlocked && <p><Lock size={15} className="inline" aria-hidden /> Free lesson access · Paid lessons locked</p>}
            {book.unlocked && <p>{Math.max(0, total - done)} lessons remaining</p>}
            <p>{complete ? 'Course complete · ' : ''}{done} of {total} {total === 1 ? 'lesson' : 'lessons'} complete</p>
            {complete && completedAt && <p>Completed <time dateTime={completedAt}>{completionDate.format(new Date(completedAt))}</time></p>}
            <Meter label={book.title + ' completion'} percent={coursePercentage(done, total)} />
            <div className="actions">
              <Link className="primary" href={path + (book.unlocked && last ? '?module=' + last : '?learn=1')} aria-label={label + ': ' + book.title}>{label}</Link>
              {complete && certificateEligible(book.slug, total, done) && <Link className="text-button"
                href={path + '?completion=1'}>Growth plan and certificate</Link>}
              {!book.unlocked && <Link className="secondary" href={path + '?upgrade=1'}>Unlock Full Workbook</Link>}
              <Link className="text-button" href={path + '?completion=1'} aria-label={'View progress: ' + book.title}>View progress</Link>
            </div>
          </article>;
        })}
      </div>}
    </section>
  </>;
}
