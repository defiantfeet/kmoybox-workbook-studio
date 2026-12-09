import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import { academicDisclaimer, academicFoundationsSchema, academicReferenceSchema, evidenceLabels, inlineReferences, orderReferences, publicReference, type AcademicFoundation, type AcademicReference } from '../lib/workbooks/academic-schema';

export const referencesHref = (slug: string) => '/course-references/' + slug;

export function ReferencesLink({ slug, preview }: { slug: string; preview?: boolean }) {
  return <Link className="text-button" href={referencesHref(slug) + (preview ? '?draft=1' : '')}>
    <BookOpen size={16} aria-hidden /> References &amp; Psychological Foundations
  </Link>;
}

export function ReferenceList({ references, preview = false }: { references: AcademicReference[]; preview?: boolean }) {
  const list = orderReferences(references.flatMap(item => {
    const source = academicReferenceSchema.safeParse(item);
    return source.success ? [source.data] : [];
  })).filter(item => preview || publicReference(item));
  return <ul className="stack">{list.map(item => {
    const { authors, year, title, kind, container, volume, issue, pages, edition, publisher, editors, doi, url, id } = item;
    const byline = authors.length > 20
      ? authors.slice(0, 19).join(', ') + ', … ' + authors.at(-1)
      : authors.length > 1 ? authors.slice(0, -1).join(', ') + ', & ' + authors.at(-1) : authors[0];
    const link = doi ? 'https://doi.org/' + doi : url;
    return <li key={id} className="academic-citation">
      <p className="eyebrow">{evidenceLabels[item.evidence]}{!publicReference(item) && ' · Requires review'}</p>
      <p>{byline} ({year}). {kind === 'book'
        ? <><cite>{title}</cite>{edition && ' (' + edition + ' ed.)'}. {container}. </>
        : kind === 'chapter'
          ? <>{title}. In {editors && editors + ' '}<cite>{container}</cite> ({volume && 'Vol. ' + volume + ', '}pp. {pages}). {publisher}. </>
          : <>{title}. <cite>{container}{volume && ', ' + volume}</cite>{issue && '(' + issue + ')'}{pages && ', ' + pages}. </>}
        {link && <a href={link} rel="noreferrer" target="_blank">{doi ? link : 'Official publication'}</a>}</p>
      {doi && url && url !== link && <Link className="text-button" href={url} rel="noreferrer" target="_blank">Publisher or archive record</Link>}
      {preview && item.verifiedOn && <p className="muted">Verified {item.verifiedOn}</p>}
    </li>;
  })}</ul>;
}

export function FoundationNotes({ foundations }: { foundations: AcademicFoundation[] }) {
  const items = academicFoundationsSchema.safeParse(foundations);
  if (!items.success) return null;
  return <>{items.data.map(found => {
    const citations = inlineReferences(found.references);
    return citations ? <p key={found.title}>{found.note.replace(/\.$/, '')} ({citations}).</p> : null;
  })}</>;
}

export function FoundationReading({ foundations, slug, preview = false }: { foundations: AcademicFoundation[]; slug: string; preview?: boolean }) {
  const data = academicFoundationsSchema.safeParse(foundations);
  if (!data.success) return null;
  const items = data.data.filter(item => preview || item.references.some(publicReference));
  if (!items.length) return null;
  return <details className="panel form-panel academic-reading">
    <summary>Psychological Foundations &amp; Further Reading</summary>
    <div className="stack">
      {items.map(item => <section className="stack" key={item.title}>
        <h4>{item.title}</h4>
        <FoundationNotes foundations={[item]} />
        <ReferenceList references={item.references} preview={preview} />
      </section>)}
      <p className="muted">The exercises and reflection prompts are original KMOYBOX educational content. The Identity Reflection Assessment is a non-validated personal reflection tool.</p>
      <p className="muted">{academicDisclaimer}</p>
      <ReferencesLink slug={slug} preview={preview} />
    </div>
  </details>;
}
