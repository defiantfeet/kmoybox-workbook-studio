import type { Metadata } from 'next';
import Link from 'next/link';
import { authURL } from '../../lib/auth/recovery';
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
import { CourseOfferLanding, CourseUpgrade } from '../../components/course-offer';
import { recordCourseVisit } from '../../lib/workbooks/course-visit';
import { PurchaseConfirmation } from '../../components/purchase-confirmation';
import { loadCommerce } from '../../lib/workbooks/commerce-data';
import { slugSchema } from '../../lib/workbooks/schema';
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

const featuredSlug = 'beyond-the-box';
const featuredPath = '/workbooks/' + featuredSlug;
const noIndex: Metadata = { robots: { index: false, follow: false } };

export async function generateMetadata({ params, searchParams }: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const { section = [] } = await params;
  const query = await searchParams;
  if (section.join('/') !== 'workbooks/' + featuredSlug || Object.keys(query).length) return noIndex;

  const [offer, site] = await Promise.all([loadCommerce(featuredSlug), Promise.resolve(authURL(featuredPath))]);
  if (!offer?.publicLanding || !site) return noIndex;
  const title = 'Beyond the Box | KMOYBOX Workbook Studio';
  const description = 'Explore identity, values, and boundaries in a 21-day personal growth workbook. Start Day 1 and the initial Identity Reflection for free.';
  const cover = authURL(offer.course?.coverId ? '/course-cover/' + offer.course.coverId : '/studio-hero.webp');
  const images = cover ? [cover.href] : [];
  return {
    title, description, alternates: { canonical: site.href },
    openGraph: { title, description, url: site.href, type: 'website', images },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}

function FeaturedCourse({ title, summary }: { title: string; summary: string }) {
  return <section className="panel form-panel" aria-labelledby="featured-course">
    <h2 id="featured-course">{title}</h2>
    <p>{summary}</p>
    <Link className="primary" href={featuredPath}>Explore Beyond the Box</Link>
  </section>;
}

export default async function Page({ params, searchParams }: {
  params: Promise<{ section?: string[] }>;
  searchParams: Promise<{ confirmation?: string; reset?: string; deleted?: string; reflection?: string; workbook?: string; module?: string; activity?: string; retake?: string; overview?: string; completion?: string; learn?: string; saved?: string; chapter?: string; preview?: string; attach?: string; checkout?: string; upgrade?: string; course?: string; intent?: string }>;
}) {
  const { section = [] } = await params;
  const query = await searchParams;
  const [current = 'dashboard', slug] = section;
  if (current === 'login' && section.length === 1) {
    if (demo) redirect('/');
    const client = await supabase();
    const returnCourse = slugSchema.safeParse(query.course).data;
    const unlock = query.intent === 'unlock';
    if (client) {
      const { data } = await client.auth.getUser();
      if (data.user) redirect(returnCourse ? coursePath(returnCourse) + (unlock ? '?upgrade=1' : '?learn=1') : '/');
    }
    return <Login configured={!!client} failed={query.confirmation === 'failed'} reset={query.reset === 'success'} course={returnCourse} unlock={unlock} deleted={query.deleted === '1'} />;
  }
  if (![...pages.map(page => page.key), 'progress', 'library', 'content-editor', 'purchases', 'my-workbooks'].includes(current) || (current === 'dashboard' && section.length)
    || section.length > (current === 'workbooks' ? 2 : 1)) notFound();
  const commerce = current === 'workbooks' && slugSchema.safeParse(slug).success ? await loadCommerce(slug) : null;
  if (commerce?.publicLanding && section.length === 2 && !demo) {
    const visitor = await supabase();
    const { data } = visitor ? await visitor.auth.getUser() : { data: null };
    if (!data?.user) return <main className="content"><CourseOfferLanding offer={commerce} signedIn={false} /></main>;
  }
  const featured = !demo && ((!section.length) || (current === 'workbooks' && section.length === 1))
    ? await loadCommerce(featuredSlug) : null;
  if (featured?.publicLanding) {
    const visitor = await supabase();
    const { data: auth } = visitor ? await visitor.auth.getUser() : { data: null };
    if (!auth?.user) return <main className="content stack">
      <h1>{current === 'workbooks' ? 'Workbook catalog' : 'KMOYBOX Workbook Studio'}</h1>
      <FeaturedCourse title={featured.title} summary={featured.summary} />
      <div className="actions"><Link href="/login">Sign in</Link>{current !== 'workbooks' && <Link href="/workbooks">Browse workbooks</Link>}</div>
    </main>;
  }
  const now = studioDay(new Date());
  const { data, name, displayName, email, client } = await studio(now);
  const engineBook = current === 'workbooks' && slug && !data.products.some(product => product.slug === slug)
    ? await publishedWorkbook(slug) : null;
  const [engineLibrary, reflection] = await Promise.all([
    current === 'workbooks' || current === 'library' || current === 'my-workbooks' || current === 'dashboard' && !demo ? workbookLibrary() : [],
    current === 'dashboard' || (current === 'journal' && typeof query.reflection === 'string')
      ? dashboardReflection(client, now, current === 'journal' ? query.reflection : undefined)
      : undefined,
  ]);
  const offer = engineLibrary.find(book => book.slug === slug);
  const needsLearning = current === 'my-workbooks' || Boolean(commerce && query.upgrade === '1') || (current === 'workbooks' && Boolean(offer?.course) && !query.activity
    && (!query.module || query.overview === '1' || query.completion === '1'));
  const learning = needsLearning ? await learningProgress(engineLibrary) : [];
  const enrolled = learning.find(item => item.slug === slug);
  let course;
  if (current === 'workbooks' && offer?.course) {
    const progress = commerce?.lessons.filter(item => item.required !== false) ?? [];
    const freeUnits = commerce?.lessons.filter(item => item.free) ?? [];
    const trialComplete = freeUnits.length > 0 && freeUnits.every(unit => engineBook?.modules.some(item => item.id === unit.id && item.completed));
    if (commerce?.paid && !commerce.fullAccess && (query.upgrade === '1'
      || (query.module && !engineBook?.modules.some(item => item.id === query.module)))) {
      course = <CourseUpgrade offer={commerce} done={enrolled?.completed_count ?? engineBook?.modules.filter(item => item.completed).length ?? 0}
        total={progress.length} trialComplete={trialComplete} />;
    } else if (commerce && (query.overview === '1' || !engineBook || (!enrolled && !query.module && query.learn !== '1' && query.completion !== '1'))) {
      course = <CourseOfferLanding offer={commerce} signedIn />;
    } else if (!engineBook || query.overview === '1' || (!query.module && query.completion !== '1' && query.learn !== '1' && !enrolled)) {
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
      const finalAssessment = engineBook.fullAccess && slug === 'beyond-the-box' && finalLesson?.completed
        && finalLesson.content.courseLesson?.activities?.some(item => item.id === identityReflectionIds.final)
        ? identityReflectionHref(finalLesson.id, 'final') : undefined;
      const plan = engineBook.fullAccess && finalLesson?.content.courseLesson?.activities?.some(item => item.id === growthPlanId)
        ? growthPlanHref(offer.slug, finalLesson.id) : undefined;
      const outline = outlineFor(engineBook);
      const displayed = commerce?.lessons.map(item => ({
        ...item, ...outline.find(unit => unit.id === item.id), locked: !engineBook.fullAccess && !item.free,
      })) ?? outline;
      const readyForNext = query.checkout === 'complete' && commerce?.fullAccess && engineBook.modules[0].completed;
      if (readyForNext && !query.module && engineBook.modules[1]) redirect(coursePath(offer.slug) + '?module=' + engineBook.modules[1].id + '&checkout=complete');
      if (query.completion === '1') course = <CourseCompletion book={engineBook.book} lessons={displayed} resume={resume.id} completedAt={enrolled?.completed_at} finalAssessment={finalAssessment} plan={plan} displayName={displayName} />;
      else if (query.module) course = <CourseReader workbook={engineBook} selected={query.module} offer={commerce} />;
      else if (hasInitialReflection && !enrolled?.last_lesson_id) {
        if (commerce && !enrolled && query.learn === '1') await recordCourseVisit(offer.slug, null, null);
        redirect(identityReflectionHref(initialLesson.id, 'initial'));
      }
      else redirect(coursePath(offer.slug) + '?module=' + resume.id);
    }
  }
  return <Shell current={current} name={name} sample={demo}>
    {current === 'dashboard' && featured?.publicLanding && <FeaturedCourse title={featured.title} summary={featured.summary} />}
    {current === 'dashboard' && reflection && <Dashboard name={name} data={data} now={now} engineLibrary={engineLibrary} reflection={reflection} {...await completedEngineCounts()} />}
    {current === 'workbooks' && query.checkout === 'complete' && commerce &&
      <PurchaseConfirmation confirmed={Boolean(offer?.owned)} />}
    {current === 'workbooks' && query.checkout === 'cancelled' && commerce && <p role="status">Checkout was interrupted. Your saved progress is available.</p>}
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
