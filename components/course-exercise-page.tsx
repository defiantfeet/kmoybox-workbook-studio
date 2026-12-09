import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Heading } from './studio';
import { CourseExercise } from './course-exercise';
import { GrowthContentContext } from './growth-content-context';
import { GrowthContentLibrary } from './growth-content-copy';
import { loadCourseExercise } from '../lib/workbooks/course-exercise-data';
import type { publishedWorkbook } from '../lib/workbooks/repository';

export async function CourseExercisePage({ workbook, lessonId, activityKey }: {
  workbook: NonNullable<Awaited<ReturnType<typeof publishedWorkbook>>>; lessonId?: string; activityKey: string;
}) {
  const { lesson, activity, available, resources, version, initial, scope, recoveryKey, completed, assessmentCount } = await loadCourseExercise(workbook, lessonId, activityKey);
  const slug = workbook.book.slug;
  const back = '/workbooks/' + slug + '?module=' + lesson.id;
  return <div className="stack">
    <Link className="text-button back" href={back}><ArrowLeft size={16} aria-hidden /> Back to {lesson.content.title}</Link>
    <p className="eyebrow">{workbook.book.title} · {lesson.content.title}</p>
    <Heading title={activity.title} subtitle={activity.instructions ?? 'Course exercise'} />
    {available ? <GrowthContentContext items={resources}>
      <CourseExercise key={scope + '/' + lesson.revision}
        target={{ slug, lessonId: lesson.id, key: activity.key, revision: lesson.revision }}
        fields={activity.fields} initial={initial} initialVersion={version} recoveryKey={recoveryKey}
        tool={activity.tool} back={back} assessment={activity.assessment} initialCompleted={completed} initialAssessmentCount={assessmentCount} />
      <GrowthContentLibrary items={resources} />
    </GrowthContentContext> : <p className="panel form-panel">This growth tool is currently unavailable. Saved responses remain in your personal data export.</p>}
  </div>;
}
