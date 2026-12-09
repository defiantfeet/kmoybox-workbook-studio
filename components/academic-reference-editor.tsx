import { ReferencesLink, ReferenceList } from './academic-references';
import { StudioForm } from './forms';
import { addBeyondTheBoxReferences, assignAcademicReference, removeAcademicReference, saveAcademicReference } from '../lib/workbooks/academic-actions';
import { academicReferenceSchema, evidenceLabels, orderReferences, type AcademicReference } from '../lib/workbooks/academic-schema';
import { editorAccess } from '../lib/workbooks/repository';
import { demo } from '../lib/session';
import type { ModuleContent } from '../lib/workbooks/schema';

function ReferenceForm({ item }: { item?: AcademicReference }) {
  return <StudioForm action={saveAcademicReference.bind(null, item?.id ?? null)} className="stack">
    <label>APA author names, one per line<textarea name="authors" required maxLength={16000} rows={3}
      defaultValue={item?.authors.join('\n')} placeholder="Author, A. A." /></label>
    <div className="editor-fields">
      <label>Publication year<input name="year" type="number" min={1600} max={2100} required defaultValue={item?.year} /></label>
      <label>Source type<select name="kind" defaultValue={item?.kind ?? 'journal'}>
        <option value="journal">Journal article</option><option value="book">Book</option><option value="chapter">Edited book chapter</option>
      </select></label>
      <label>Evidence type<select name="evidence" defaultValue={item?.evidence ?? 'theory'}>
        {Object.entries(evidenceLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>
    <label>Publication title<input name="title" maxLength={500} required defaultValue={item?.title} /></label>
    <label>Journal, publisher, or edited book<input name="container" maxLength={300} required defaultValue={item?.container} /></label>
    <div className="editor-fields">
      {(['volume', 'issue', 'pages', 'edition', 'editors', 'publisher'] as const).map(name => <label key={name}>{name[0].toUpperCase() + name.slice(1)}
        <input name={name} defaultValue={item?.[name]} maxLength={name === 'editors' ? 400 : 200} /></label>)}
    </div>
    <label>DOI<input name="doi" maxLength={200} defaultValue={item?.doi} placeholder="10.xxxx/xxxxx" /></label>
    <label>Official publication link<input type="url" name="url" maxLength={400} defaultValue={item?.url} /></label>
    <label>Verification source link<input type="url" name="verificationSource" maxLength={400} defaultValue={item?.verificationSource} /></label>
    <label>Verification date<input name="verifiedOn" type="date" defaultValue={item?.verifiedOn} /></label>
    <label><input type="checkbox" name="reviewRequired" defaultChecked={item?.reviewRequired ?? !item} /> Requires verification or review</label>
    <button className="secondary">Save library reference</button>
  </StudioForm>;
}

export async function AcademicReferenceEditor({ slug, lessons }: { slug: string; lessons: { id: string; content: ModuleContent }[] }) {
  if (demo) return <ReferencesLink slug={slug} preview />;
  const { client } = await editorAccess();
  const result = await client.from('academic_reference_library').select('record').limit(500);
  if (result.error) throw new Error('The academic reference library could not load.');
  const catalog = orderReferences(result.data.flatMap(row => {
    const parsed = academicReferenceSchema.safeParse(row.record);
    return parsed.success ? [parsed.data] : [];
  }));
  const chapters = Map.groupBy(lessons, item => item.content.chapterOrder);
  const assigned = orderReferences(lessons.flatMap(item => {
    const lesson = item.content.courseLesson;
    return [...(lesson?.bibliography ?? []), ...(lesson?.foundations ?? []).flatMap(found => found.references)];
  }));
  const selectable = new Map([...assigned, ...catalog].map(item => [item.id, item]));

  return <section className="panel form-panel stack">
    <h2>Academic reference library</h2>
    <p className="muted">Assign library references to course drafts. Published references use the saved lesson snapshot.</p>
    <ReferencesLink slug={slug} preview />
    {slug === 'beyond-the-box' && <StudioForm action={addBeyondTheBoxReferences}>
      <button className="secondary">Add Beyond the Box bibliography to draft</button>
    </StudioForm>}
    <details><summary>Add a library reference</summary><ReferenceForm /></details>
    {catalog.map(item => <details key={item.id}>
      <summary>{item.title} ({item.year}){item.reviewRequired && ' · Requires review'}</summary>
      <ReferenceList references={[item]} preview />
      <ReferenceForm item={item} />
      <StudioForm action={removeAcademicReference.bind(null, item.id)}><button className="text-button">Remove from library</button></StudioForm>
    </details>)}
    {lessons.length > 0 && selectable.size > 0 && <details>
      <summary>Manage references for this course</summary>
      <StudioForm action={assignAcademicReference.bind(null, slug)} className="stack">
        <label>Reference<select name="reference" required>
          {Array.from(selectable, ([id, item]) => <option key={id} value={id}>{item.title} ({item.year})</option>)}
        </select></label>
        <label>Apply to<select name="target" required>
          <option value="course">Course bibliography</option>
          {Array.from(chapters, ([number, units]) => <optgroup key={number} label={units[0].content.chapter}>
            <option value={'module:' + number}>All lessons in {units[0].content.chapter}</option>
            {units.map(lesson => <option key={lesson.id} value={'lesson:' + lesson.id}>{lesson.content.title}</option>)}
          </optgroup>)}
        </select></label>
        <label>Theory or concept<input name="concept" maxLength={180} /></label>
        <label>How the reference relates to the lesson<textarea name="note" rows={3} maxLength={1200} /></label>
        <div className="actions">
          <button name="command" value="assign" className="primary">Assign to draft</button>
          <button name="command" value="remove" className="secondary">Remove from draft</button>
        </div>
      </StudioForm>
    </details>}
  </section>;
}
