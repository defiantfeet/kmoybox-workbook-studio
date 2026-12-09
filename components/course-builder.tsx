import Link from 'next/link';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { courseBuilder } from '../lib/workbooks/course-builder-data';
import { manageCourse } from '../lib/workbooks/course-builder-actions';
import { StudioForm } from './forms';
import { CourseCover } from './course-cover';

type Builder = Awaited<ReturnType<typeof courseBuilder>>;

export function CourseBuilderControls({ data, base }: { data: Builder; base: string }) {
  const { settings, book, version, scheduled, stats, lessons, published } = data;
  const archived = book.course_visibility === 'archived';
  const live = published && (!book.course_visibility || book.course_visibility === 'available');
  const action = manageCourse.bind(null, book.slug, version);
  const status = archived ? 'Archived' : live ? 'Published' : book.course_visibility === 'unpublished' ? 'Unpublished' : 'Draft';

  return <section className="panel form-panel stack" aria-labelledby="course-builder">
    <h2 id="course-builder">Course Builder</h2>
    <p>{status}{scheduled && ' · Scheduled for ' + new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
    }).format(new Date(scheduled)) + ' UTC'}</p>
    {lessons.length > 0 && <Link className="secondary" href={base + '&preview=1'}>Preview as a customer</Link>}
    <details>
      <summary>Course details and cover</summary>
      <CourseCover coverId={settings.course.coverId} />
      <StudioForm action={action} className="stack">
        <input type="hidden" name="command" value="settings" />
        <fieldset disabled={archived} className="stack">
          <div className="editor-fields">
            <label>Course title<input name="title" maxLength={120} required defaultValue={settings.title} /></label>
            <label>Subtitle<input name="subtitle" maxLength={160} required defaultValue={settings.course.subtitle} /></label>
            <label>Category<input name="category" maxLength={120} defaultValue={settings.course.category} /></label>
            <label>Collection<input name="collection" maxLength={120} required defaultValue={settings.course.collection} /></label>
            <label>Volume<input name="volume" maxLength={20} required defaultValue={settings.course.volume} /></label>
            <label>Estimated duration in days<input name="durationDays" type="number" min={1} max={999} required defaultValue={settings.course.durationDays} /></label>
            <label>Difficulty<select name="difficulty" defaultValue={settings.course.difficulty}>
              <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
            </select></label>
            <label>Price in USD<input name="price" type="number" step="0.01" min={0} max={999999.99} defaultValue={(settings.amount / 100).toFixed(2)} /></label>
            <label>Stripe Test Price ID<input name="stripePriceId" maxLength={206} defaultValue={settings.stripePriceId ?? ''} /></label>
            <label>Cover image<input name="cover" type="file" accept="image/png,image/jpeg,image/webp" /></label>
          </div>
          <p className="muted">Choose a PNG, JPEG, or WebP up to 512 KB. Use $0 for a free course.</p>
          <label>Course description<textarea name="summary" maxLength={500} rows={3} required defaultValue={settings.summary} /></label>
          <div><button className="primary">Save course details</button></div>
        </fieldset>
      </StudioForm>
    </details>
    <details>
      <summary>Duplicate course</summary>
      <StudioForm action={action} className="stack">
        <input type="hidden" name="command" value="duplicate" />
        <label>Copy URL name<input name="slug" required maxLength={64} pattern="[a-z0-9]+(-[a-z0-9]+)*" /></label>
        <button className="secondary">Duplicate as draft</button>
      </StudioForm>
    </details>
    <section className="stack" aria-labelledby="course-release">
      <h3 id="course-release">Publication</h3>
      <StudioForm action={action}>
        <div className="actions">
          {archived ? <button className="secondary" name="command" value="restore">Restore as unpublished</button> : <>
            <button className="primary" name="command" value="publish" disabled={!lessons.length}>Publish course drafts</button>
            <button className="secondary" name="command" value="unpublish" disabled={!live}>Unpublish course</button>
            <button className="secondary" name="command" value="archive">Archive course</button>
          </>}
          {scheduled && <button className="secondary" name="command" value="cancel">Cancel scheduled publication</button>}
        </div>
      </StudioForm>
      {!archived && lessons.length > 0 && <StudioForm action={action} className="stack">
        <input type="hidden" name="command" value="schedule" />
        <label>Publication date and time (UTC)<input name="releaseAt" type="datetime-local" required /></label>
        <button className="secondary">Schedule publication</button>
      </StudioForm>}
    </section>
    <section aria-labelledby="course-stats">
      <h3 id="course-stats">Course statistics</h3>
      <p>{stats.enrolled} enrolled · {stats.completed} completed</p>
      <p className="muted">Enrollment counts members who enrolled, purchased, or saved course activity. Completion counts members who completed every current lesson revision.</p>
    </section>
  </section>;
}

export function CourseOutline({ data, base, selected }: { data: Builder; base: string; selected?: string }) {
  const { book, groups, lessons, version } = data;
  const archived = book.course_visibility === 'archived';
  const action = manageCourse.bind(null, book.slug, version);
  return <div className="stack">
    {groups.map((group, index) => {
      const items = lessons.filter(lesson => lesson.content.chapterOrder === group.order);
      return <section key={group.id} className="editor-preview stack" aria-label={group.title}>
        <h3>{group.title}</h3>
        {!archived && <details>
          <summary>Edit module</summary>
          <StudioForm action={action} className="stack">
            <input type="hidden" name="id" value={group.id} />
            <label>Module name<input name="title" maxLength={120} required defaultValue={group.title} /></label>
            <button className="secondary" name="command" value="module-edit">Save module</button>
          </StudioForm>
        </details>}
        {!archived && <StudioForm action={action}>
          <input type="hidden" name="id" value={group.id} />
          <div className="actions">
            <button className="secondary" name="command" value="module-up" disabled={index === 0} aria-label={'Move module ' + group.title + ' up'}><ArrowUp size={16} aria-hidden /></button>
            <button className="secondary" name="command" value="module-down" disabled={index === groups.length - 1} aria-label={'Move module ' + group.title + ' down'}><ArrowDown size={16} aria-hidden /></button>
          </div>
        </StudioForm>}
        <ul className="editor-list">{items.map((item, lessonIndex) => <li key={item.id}>
          <Link className="text-button" aria-current={selected === item.id ? 'page' : undefined} href={base + '&module=' + item.id}>{item.content.title}</Link>
          <small>{item.revision === 0 ? 'Draft' : item.revision === item.edit_version ? 'Published' : 'Unpublished changes'}</small>
          {!archived && items.length > 1 && <StudioForm action={action}>
            <input type="hidden" name="id" value={item.id} />
            <div className="actions">
              <button className="secondary" name="command" value="lesson-up" disabled={lessonIndex === 0} aria-label={'Move lesson ' + item.content.title + ' up'}><ArrowUp size={16} aria-hidden /></button>
              <button className="secondary" name="command" value="lesson-down" disabled={lessonIndex === items.length - 1} aria-label={'Move lesson ' + item.content.title + ' down'}><ArrowDown size={16} aria-hidden /></button>
            </div>
          </StudioForm>}
        </li>)}</ul>
        {!archived && <Link className="text-button" href={base + '&module=new&chapter=' + group.order} aria-label={'New lesson in ' + group.title}>Add lesson</Link>}
      </section>;
    })}
    {!archived && <details>
      <summary>Add module</summary>
      <StudioForm action={action} className="stack">
        <input type="hidden" name="command" value="module-add" />
        <label>New module name<input name="title" required maxLength={120} /></label>
        <button className="secondary">Create module</button>
      </StudioForm>
    </details>}
  </div>;
}
