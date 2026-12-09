import 'server-only';

import { createHmac, randomBytes } from 'node:crypto';
import { notFound } from 'next/navigation';
import { account } from '../data';
import { publishedGrowthContent } from '../becoming/content-data';
import { contentFor, moduleAvailable } from '../becoming/content-catalog';
import { demo } from '../session';
import { demoWorkbookSession, readDemoWorkbooks } from './demo-store';
import { lessonActivities } from './course-tool-catalog';
import { exerciseAnswers } from './exercise-schema';
import type { publishedWorkbook } from './repository';

type Workbook = NonNullable<Awaited<ReturnType<typeof publishedWorkbook>>>;
const demoSecret = randomBytes(32);

export async function loadCourseExercises(workbook: Workbook, lessonId: string | undefined, key?: string) {
  const { book } = workbook;
  const lesson = workbook.modules.find(item => item.id === lessonId);
  if (!book.course || !lesson) notFound();
  const activities = lessonActivities(lesson.content).filter(item => !key || item.key === key);
  if (!activities.length) return [];

  const session = demo ? null : await account();
  const [published, records, owner] = await Promise.all([
    activities.some(item => item.tool) ? publishedGrowthContent(session?.client ?? null) : [],
    session ? session.client.from('course_exercise_attempts').select('exercise_key,answers,version')
      .eq('user_id', session.user.id).eq('course_slug', book.slug).eq('lesson_id', lesson.id)
      .in('exercise_key', activities.map(item => item.key)).then(result => {
        if (result.error) throw new Error('Your saved course exercises could not be loaded.');
        return result.data;
      }) : readDemoWorkbooks().then(state => state.exerciseAttempts?.filter(item => item.course_slug === book.slug && item.lesson_id === lesson.id)),
    session?.user.id ?? demoWorkbookSession(),
  ]);
  const attempts = new Map(records?.map(record => [record.exercise_key, record]));
  const secret = demo ? demoSecret : process.env.STUDIO_AUTH_SECRET;
  return activities.map(activity => {
    const available = !activity.tool || moduleAvailable(published, activity.tool);
    const resources = activity.tool ? contentFor(published, activity.tool) : [];
    const scope = [book.slug, lesson.id, activity.key].join('/');
    const record = attempts.get(activity.key);
    const recoveryKey = owner && secret && Buffer.byteLength(secret) >= 32
      ? createHmac('sha256', secret).update(JSON.stringify(['course-exercise-recovery-v1', owner, scope])).digest('base64')
      : undefined;
    const initial = exerciseAnswers(activity.fields, record?.answers ?? {}, true);
    if (!initial) throw new Error('Your saved course exercise could not be read.');
    return { lesson, activity, available, resources, version: record?.version ?? 0, initial, scope, recoveryKey };
  });
}

export async function loadCourseExercise(workbook: Workbook, lesson: string | undefined, key: string) {
  const [item] = await loadCourseExercises(workbook, lesson, key);
  if (!item) notFound();
  return item;
}
