import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Heading } from './studio';
import { CourseConversionEvent } from './course-conversion-events';
import { CourseExercise } from './course-exercise';
import { GrowthContentContext } from './growth-content-context';
import { GrowthContentLibrary } from './growth-content-copy';
import { manifestoId } from '../lib/workbooks/commerce';
import { growthPlanHref, growthPlanKey, growthPlanPdfPath } from '../lib/workbooks/growth-plan';
import { loadCourseExercise } from '../lib/workbooks/course-exercise-data';
import { beyondTheBoxIdentityReflection } from '../content/beyond-the-box';
import { identityReflectionHref, identityReflectionJournal, identityReflectionNotice, identityReflectionPhase, reflectionRatings } from '../lib/workbooks/identity-reflection';
import { loadIdentityReflection } from '../lib/workbooks/identity-reflection-data';
import { IdentityReflectionResults } from './identity-reflection-results';
import type { publishedWorkbook } from '../lib/workbooks/repository';

export async function CourseExercisePage({ workbook, lessonId, activityKey, retake }: {
  workbook: NonNullable<Awaited<ReturnType<typeof publishedWorkbook>>>; lessonId?: string; activityKey: string; retake?: boolean;
}) {
  const { lesson, activity, available, resources, version, initial, scope, recoveryKey, completed, assessmentCount } = await loadCourseExercise(workbook, lessonId, activityKey);
  const slug = workbook.book.slug;
  const lessonHref = '/workbooks/' + slug + '?module=' + lesson.id;
  const identityPhase = identityReflectionPhase(slug, activity.key);
  const planPdfHref = activity.key === growthPlanKey ? growthPlanPdfPath(slug, lesson.id) : undefined;
  const back = identityPhase === 'final' ? '/workbooks/' + slug + '?completion=1' : lessonHref;
  const resultHref = identityPhase ? identityReflectionHref(lesson.id, identityPhase) : undefined;
  if (!workbook.fullAccess && (identityPhase === 'final' || planPdfHref || activity.key === 'custom:' + manifestoId || activity.key === 'custom:' + identityReflectionJournal.id)) return <Link href={'/workbooks/' + slug + '?upgrade=1'}>Unlock the full workbook</Link>;
  if (identityPhase === 'final' && !lesson.completed) return <div className="stack">
    <Heading title={activity.title} subtitle="This optional reflection is available after Day 21." />
    <Link className="secondary" href={lessonHref}>Return to Day 21</Link>
  </div>;
  const comparison = identityPhase ? await loadIdentityReflection(workbook.fullAccess) : undefined;
  const submitted = identityPhase && comparison?.[identityPhase];
  const previous = identityPhase === 'initial' ? comparison?.latestInitial : comparison?.final;
  const formAnswers = retake && previous && JSON.stringify(reflectionRatings(initial)) === JSON.stringify(previous) ? {} : initial;
  const journalKey = 'custom:' + identityReflectionJournal.id;
  const journal = identityPhase === 'final' && submitted && lesson.content.courseLesson?.activities?.some(item => item.id === identityReflectionJournal.id)
    ? await loadCourseExercise(workbook, lesson.id, journalKey) : undefined;
  return <div className={identityPhase || planPdfHref ? 'course-experience stack' : 'stack'}>
    <Link className="text-button back" href={back}><ArrowLeft size={16} aria-hidden /> {identityPhase === 'initial' ? 'Continue to Day 1' : identityPhase === 'final' ? 'View course progress' : 'Back to ' + lesson.content.title}</Link>
    {identityPhase === 'initial' && !submitted && <CourseConversionEvent slug={slug} kind="assessment_start" />}
    <p className="eyebrow">{workbook.book.title} · {identityPhase === 'initial' ? 'Before Day 1' : identityPhase === 'final' ? 'After Day 21' : lesson.content.title}</p>
    <Heading title={activity.title} subtitle={activity.instructions ?? 'Course exercise'} />
    {identityPhase && <p className="muted">{identityReflectionNotice} {beyondTheBoxIdentityReflection.disclaimer}</p>}
    {comparison && (comparison.initial || comparison.final) && <IdentityReflectionResults initial={comparison.initial} final={comparison.final} />}
    {submitted && !retake ? <div className="actions">
      <Link className="secondary" href={resultHref + '&retake=1'}>Take another {identityPhase} reflection</Link>
    </div> : available ? <GrowthContentContext items={resources}>
      <CourseExercise key={scope + '/' + lesson.revision + '/' + (retake ? assessmentCount : 'first')}
        target={{ slug, lessonId: lesson.id, key: activity.key, revision: lesson.revision }}
        fields={activity.fields} initial={formAnswers} initialVersion={version} recoveryKey={recoveryKey}
        tool={activity.tool} back={back} identityPhase={identityPhase} assessmentResultHref={resultHref} retake={retake}
        assessment={activity.assessment} initialCompleted={completed} initialAssessmentCount={assessmentCount} planPdfHref={planPdfHref} />
      <GrowthContentLibrary items={resources} />
    </GrowthContentContext> : <p className="panel form-panel">This growth tool is currently unavailable. Saved responses remain in your personal data export.</p>}
    {identityPhase === 'final' && lesson.content.courseLesson?.activities?.some(item => 'custom:' + item.id === growthPlanKey)
      && <Link className="secondary" href={growthPlanHref(slug, lesson.id)}>Open your 90-day growth plan</Link>}
    {journal && <section className="stack" aria-label={journal.activity.title}>
      <h3>{journal.activity.title}</h3>
      <CourseExercise key={journal.scope} target={{ slug, lessonId: lesson.id, key: journalKey, revision: lesson.revision }}
        fields={journal.activity.fields} initial={journal.initial} initialVersion={journal.version} recoveryKey={journal.recoveryKey}
        initialCompleted={journal.completed} initialAssessmentCount={0} />
    </section>}
  </div>;
}
