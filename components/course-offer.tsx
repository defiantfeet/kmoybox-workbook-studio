import Link from 'next/link';
import { Check } from 'lucide-react';
import { beyondTheBoxFeatures, courseFeatures, priceLabel, type CourseOffer } from '../lib/workbooks/commerce';
import { enrollCourse } from '../lib/workbooks/course-learning-actions';
import { startWorkbookCheckout } from '../lib/payments/actions';
import { CourseBanner, CourseCurriculum, coursePath, coursePercentage } from './course-learning';
import { StudioForm } from './forms';
import { Meter } from './studio';
import { ReferencesLink } from './academic-references';
import { CourseConversionEvent } from './course-conversion-events';

export function CoursePrice({ offer }: { offer: CourseOffer }) {
  return <p className="course-facts">{offer.amount < offer.regularAmount && 'Introductory price · '}
    <strong>{priceLabel(offer.amount)}</strong>{offer.amount < offer.regularAmount && <> · Regular price <s>{priceLabel(offer.regularAmount)}</s></>}
    {' · One-time purchase'}</p>;
}

function Purchase({ offer, label, signedIn }: { offer: CourseOffer; label: string; signedIn: boolean }) {
  if (!offer.purchasable) return <p className="muted">Checkout is currently unavailable.</p>;
  if (!signedIn) return <Link className="primary" href={'/login?course=' + offer.slug + '&intent=unlock'}>{label}</Link>;
  return <StudioForm action={startWorkbookCheckout.bind(null, offer.slug)}><button className="primary">{label}</button></StudioForm>;
}

function Features({ offer, upgrade = false }: { offer: CourseOffer; upgrade?: boolean }) {
  const remaining = offer.lessons.filter(item => !item.free).length;
  const features = offer.slug === 'beyond-the-box' ? beyondTheBoxFeatures : courseFeatures;
  return <ul className="stack">{[...(upgrade && remaining ? [remaining + ' additional guided lessons'] : []), ...features].map(feature =>
    <li key={feature}><Check size={16} aria-hidden className="inline" /> {feature}</li>)}</ul>;
}

export function CourseOfferLanding({ offer, signedIn }: { offer: CourseOffer; signedIn: boolean }) {
  const login = '/login?course=' + offer.slug;
  const path = coursePath(offer.slug);
  const free = offer.lessons.some(item => item.free);
  return <div className="course-experience stack">
    <CourseConversionEvent slug={offer.slug} kind="landing_view" />
    <CourseBanner book={{ ...offer, sample: false }} cover>
      <ReferencesLink slug={offer.slug} />
      <p>{offer.summary}</p>
      <p className="course-facts">{offer.course?.durationDays} days · {offer.lessons.length} lessons · About {Math.ceil(offer.lessons.reduce((sum, lesson) => sum + Number(lesson.minutes), 0) / 60)} hours · Self-paced</p>
      {offer.paid ? <CoursePrice offer={offer} /> : <p className="course-facts">Free course</p>}
      <div className="actions">
        {offer.fullAccess ? <Link className="primary" href={path + '?learn=1'}>Continue course</Link> : free || !offer.paid
          ? signedIn ? <StudioForm action={enrollCourse.bind(null, offer.slug)}><button className="primary">Start Your Free Lesson</button></StudioForm>
            : <Link className="primary" href={login}>Start Your Free Lesson</Link> : null}
        {offer.paid && !offer.fullAccess && <Purchase offer={offer} label="Unlock the Full Workbook" signedIn={signedIn} />}
      </div>
      {free && !offer.fullAccess && <p className="muted">A free account is required to save your work. No credit card required.</p>}
    </CourseBanner>
    <section className="panel form-panel stack">
      <h2>Course introduction</h2><p>{offer.introduction || offer.summary}</p>
      <p className="muted">An educational personal development workbook for self-reflection. It does not provide clinical assessment or treatment.</p>
    </section>
    <CourseCurriculum lessons={offer.lessons.map(item => ({ ...item, locked: !offer.fullAccess && !item.free }))} />
    <section className="panel form-panel stack">
      <h2>Learning objectives</h2><ul className="stack">{offer.lessons.map(item => <li key={item.id}>{item.objective}</li>)}</ul>
      {offer.paid && <><h2>Included with purchase</h2><Features offer={offer} /></>}
    </section>
  </div>;
}

export function CourseUpgrade({ offer, done, total, trialComplete }: { offer: CourseOffer; done: number; total: number; trialComplete: boolean }) {
  return <div className="course-experience stack">
    <CourseBanner book={{ ...offer, sample: false }}>
      <p className="eyebrow">{trialComplete ? 'FREE LESSON COMPLETE' : 'FULL WORKBOOK'}</p>
      <h2>{trialComplete ? offer.conversionHeading || 'You completed your free lesson.' : 'Continue your journey'}</h2>
      {trialComplete && offer.conversionBody && <p>{offer.conversionBody}</p>}
      <p>{done} of {total} lessons complete</p><Meter label="Course progress" percent={coursePercentage(done, total)} />
    </CourseBanner>
    <section className="panel form-panel stack">
      <h2>{trialComplete ? 'Continue your journey' : 'Included with the full workbook'}</h2>
      <Features offer={offer} upgrade />
      <CoursePrice offer={offer} />
      <Purchase offer={offer} signedIn label={offer.purchaseButton || 'Unlock the Full Workbook'} />
      <Link className="text-button" href="/my-workbooks">Return to My Dashboard</Link>
    </section>
  </div>;
}
