import { demo } from '../lib/session';
import { editorAccess } from '../lib/workbooks/repository';
import { beyondTheBoxCommerce, priceLabel } from '../lib/workbooks/commerce';
import { saveCourseCommerce } from '../lib/workbooks/commerce-actions';
import { StudioForm } from './forms';

export async function CourseCommerceEditor({ slug, lessons }: {
  slug: string; lessons: { id: string; content: { title: string; chapter: string; chapterOrder: number } }[];
}) {
  if (demo) return null;
  const { client } = await editorAccess();
  const [settings, report] = await Promise.all([
    client.from('course_commerce').select('*').eq('slug', slug).maybeSingle(),
    client.rpc('course_conversion_report', { book_slug: slug }),
  ]);
  if (settings.error || report.error) throw new Error('Course pricing and conversion settings could not load.');
  const state = settings.data ?? (slug === 'beyond-the-box' ? beyondTheBoxCommerce : {});
  const metrics = report.data;
  const percent = (count: number, total: number) => total ? Math.round(100 * count / total) + '%' : '—';
  const date = (value?: string) => value ? new Date(value).toISOString().slice(0, 16) : '';
  return <section className="panel form-panel stack">
    <h2>Pricing, access and conversion</h2>
    <p className="muted">These settings control the storefront for published courses. Saving them leaves draft courses in draft.</p>
    <StudioForm action={saveCourseCommerce.bind(null, slug)} className="stack">
      <div className="editor-fields">
        <label>Access model<select name="type" defaultValue={state.paid === false || !state.paid ? 'free' : 'paid'}>
          <option value="free">Entirely free</option><option value="paid">One-time purchase</option>
        </select></label>
        <label>Public course landing page<input type="checkbox" name="public" defaultChecked={state.public_landing ?? true} /></label>
        <label>Regular price (USD)<input name="regular" inputMode="decimal" defaultValue={state.regular_amount ? (state.regular_amount / 100).toFixed(2) : ''} /></label>
        <label>Regular Stripe test Price ID<input name="regular_price" defaultValue={state.regular_price ?? ''} /></label>
        <label>Promotional price (USD)<input name="promo" inputMode="decimal" defaultValue={state.promo_amount ? (state.promo_amount / 100).toFixed(2) : ''} /></label>
        <label>Promotional Stripe test Price ID<input name="promo_price" defaultValue={state.promo_price ?? ''} /></label>
        <label>Promotion start (UTC)<input type="datetime-local" name="start" defaultValue={date(state.promo_start)} /></label>
        <label>Promotion end (UTC)<input type="datetime-local" name="end" defaultValue={date(state.promo_end)} /></label>
      </div>
      <details><summary>Choose free modules or individual lessons</summary>
        <p className="muted">Selecting a module includes all of its current lesson drafts. Leave all options unchecked for a fully paid course.</p>
        {Array.from(Map.groupBy(lessons, lesson => lesson.content.chapterOrder), ([number, items]) => <fieldset className="stack" key={number}>
          <legend>{items[0].content.chapter}</legend>
          <label><input type="checkbox" name="modules" value={number} /> All lessons in this module</label>
          {items.map(item => <label key={item.id}><input type="checkbox" name="lessons" value={item.id}
            defaultChecked={state.free_lessons?.includes(item.id)} /> {item.content.title}</label>)}
        </fieldset>)}
      </details>
      <label>Course introduction<textarea name="introduction" maxLength={3000} defaultValue={state.introduction ?? ''} /></label>
      <label>Free lesson completion heading<input name="heading" maxLength={180} defaultValue={state.conversion_heading ?? ''} /></label>
      <label>Free lesson completion message<textarea name="body" maxLength={3000} defaultValue={state.conversion_body ?? ''} /></label>
      <label>Purchase button label<input name="button" maxLength={100} defaultValue={state.purchase_button ?? ''} /></label>
      <button className="primary">Save pricing and access</button>
    </StudioForm>
    <h3>Course conversion</h3>
    <dl className="identity-reflection-totals">
      {Object.entries({
        'Landing page views': metrics.events.landing_view ?? 0,
        'Free lesson registrations': metrics.registrations,
        'Initial assessment starts': metrics.events.assessment_start ?? 0,
        'Initial assessment completions': metrics.assessments,
        'Free lesson starts': metrics.events.free_lesson_start ?? 0,
        'Free lesson completions': metrics.freeCompletions,
        'Upgrade button clicks': metrics.events.upgrade_click ?? 0,
        'Checkout starts': metrics.events.checkout_start ?? 0,
        'Successful purchases': metrics.purchases,
        'Free-to-paid conversion': percent(metrics.upgrades, metrics.registrations),
        'Paid course completion': percent(metrics.paidCompletions, metrics.paidCustomers),
        'Revenue after refunds': priceLabel(metrics.revenue),
      }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  </section>;
}
