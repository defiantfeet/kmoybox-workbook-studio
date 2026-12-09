import { notFound, redirect } from 'next/navigation';
import { Goals, Journal } from '../../components/personal';
import { workbookLinks } from '../../lib/personal/workbook-links';
import { LockedWorkbook, Purchases } from '../../components/storefront';
import { purchaseHistory } from '../../lib/payments/history';
import { Login } from '../../components/forms';
import { Progress, Workbook, Workbooks } from '../../components/sections';
import { pages, Shell } from '../../components/studio';
import { Dashboard } from '../../components/dashboard';
import { Account } from '../../components/account';
import { ContentEditor } from '../../components/content-editor';
import { CourseExercisePage } from '../../components/course-exercise-page';
import { CourseCompletion, CourseLanding, MyWorkbooks, coursePath } from '../../components/course-learning';
import { CourseReader, outlineFor, resumeCourse } from '../../components/course-reader';
import { growthPlanHref, growthPlanId } from '../../lib/workbooks/growth-plan';
import { identityReflectionHref, identityReflectionIds } from '../../lib/workbooks/identity-reflection';
import { courseOutline, learningProgress } from '../../lib/workbooks/course-learning';
import { WorkbookEngine } from '../../components/workbook-engine';
import { canEditWorkbooks, completedEngineCounts, publishedWorkbook, workbookLibrary } from '../../lib/workbooks/repository';
import { dashboardReflection } from '../../lib/becoming/content-data';
import { studioDay } from '../../lib/model';
import { studio } from '../../lib/data';
import { demo, supabase } from '../../lib/session';

export default async function Page({ params, searchParams }: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ confirmation?: string; reset?: string; deleted?: string; reflection?: string; workbook?: string; module?: string; activity?: string; retake?: string; overview?: string; completion?: string; learn?: string; saved?: string; chapter?: string; preview?: string; attach?: string; checkout?: string }>;
}) {
  const { section = [] } = await params;
  const [current = 'dashboard', slug] = section;
  if (current === 'login' && section.length === 1) {
    if (demo) redirect('/');
    const client = await supabase();
    if (client) {
      const { data } = await client.auth.getUser();
      if (data.user) redirect('/');
    }
    const query = await searchParams;
    return <Login configured={!!client} failed={query.confirmation === 'failed'} reset={query.reset === 'success'} deleted={query.deleted === '1'} />;
  }
  if (![...pages.map(page => page.key), 'progress', 'library', 'content-editor', 'purchases', 'my-workbooks'].includes(current) || (current === 'dashboard' && section.length)
    || section.length > (current === 'workbooks' ? 2 : 1)) notFound();
  const now = studioDay(new Date());
  const { data, name, displayName, email, client } = await studio(now);
  const query = await searchParams;
  const engineBook = current === 'workbooks' && slug && !data.products.some(product => product.slug === slug)
    ? await publishedWorkbook(slug) : null;
  const [engineLibrary, reflection] = await Promise.all([
    current === 'workbooks' || current === 'library' || current === 'my-workbooks' || current === 'dashboard' && !demo ? workbookLibrary() : [],
    current === 'dashboard' || (current === 'journal' && typeof query.reflection === 'string')
      ? dashboardReflection(client, now, current === 'journal' ? query.reflection : undefined)
      : undefined,
  ]);
  const offer = engineLibrary.find(book => book.slug === slug);
  const needsLearning = current === 'my-workbooks' || (current === 'workbooks' && Boolean(offer?.course) && !query.activity
    && (!query.module || query.overview === '1' || query.completion === '1'));
  const learning = needsLearning ? await learningProgress(engineLibrary) : [];
  const enrolled = learning.find(item => item.slug === slug);
  let course;
  if (current === 'workbooks' && offer?.course) {
    if (!engineBook || query.overview === '1' || (!query.module && query.completion !== '1' && query.learn !== '1' && !enrolled)) {
      const outline = engineBook ? outlineFor(engineBook) : await courseOutline(offer);
      if (!outline.length) notFound();
      course = <CourseLanding book={offer} outline={outline} enrolled={enrolled} />;
    } else if (query.activity) {
      course = <CourseExercisePage workbook={engineBook} lessonId={query.module} activityKey={query.activity} retake={query.retake === '1'} />;
    } else {
      const resume = resumeCourse(engineBook, enrolled?.last_lesson_id);
      const finalLesson = engineBook.modules.at(-1);
      const initialLesson = engineBook.modules[0];
      const hasInitialReflection = slug === 'beyond-the-box' && initialLesson.content.courseLesson?.activities?.some(item => item.id === identityReflectionIds.initial);
      const finalAssessment = slug === 'beyond-the-box' && finalLesson?.completed
        && finalLesson.content.courseLesson?.activities?.some(item => item.id === identityReflectionIds.final)
        ? identityReflectionHref(finalLesson.id, 'final') : undefined;
      const plan = finalLesson?.content.courseLesson?.activities?.some(item => item.id === growthPlanId)
        ? growthPlanHref(offer.slug, finalLesson.id) : undefined;
      if (query.completion === '1') course = <CourseCompletion book={engineBook.book} lessons={outlineFor(engineBook)} resume={resume.id} completedAt={enrolled?.completed_at} finalAssessment={finalAssessment} plan={plan} displayName={displayName} />;
      else if (query.module) course = <CourseReader workbook={engineBook} selected={query.module} />;
      else if (hasInitialReflection && !enrolled?.last_lesson_id) redirect(identityReflectionHref(initialLesson.id, 'initial'));
      else redirect(coursePath(offer.slug) + '?module=' + resume.id);
    }
  }
  return <Shell current={current} name={name} sample={demo}>
    {current === 'dashboard' && reflection && <Dashboard name={name} data={data} now={now} engineLibrary={engineLibrary} reflection={reflection} {...await completedEngineCounts()} />}
    {current === 'workbooks' && (course ?? (engineBook ? <WorkbookEngine workbook={engineBook} selected={query.module} />
      : offer && !offer.unlocked ? <LockedWorkbook book={offer} />
      : slug ? <Workbook slug={slug} data={data} /> : <Workbooks data={data} engineLibrary={engineLibrary} />))}
    {current === 'my-workbooks' && <MyWorkbooks courses={learning} />}
    {current === 'journal' && <Journal data={data} links={await workbookLinks(data, true)} attached={query.attach} reflection={reflection?.prompt} />}
    {current === 'goals' && <Goals data={data} attached={query.attach} links={await workbookLinks(data, false)} />}
    {current === 'account' && <Account displayName={displayName} email={email} sample={demo} canEdit={await canEditWorkbooks()} />}
    {current === 'content-editor' && <ContentEditor query={query} />}
    {current === 'progress' && <Progress data={data} />}
    {current === 'library' && <Workbooks data={data} library engineLibrary={engineLibrary.filter(book => book.owned)} />}
    {current === 'purchases' && <Purchases rows={await purchaseHistory()} returned={query.checkout === 'complete'} />}
  </Shell>;
}
