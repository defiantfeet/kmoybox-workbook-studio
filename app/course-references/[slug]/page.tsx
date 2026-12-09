import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Heading } from '../../../components/studio';
import { ReferenceList } from '../../../components/academic-references';
import { academicDisclaimer } from '../../../lib/workbooks/academic-schema';
import { courseAcademicReferences } from '../../../lib/workbooks/academic-data';
import { slugSchema } from '../../../lib/workbooks/schema';

export default async function CourseReferences({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ draft?: string }>;
}) {
  const { slug } = await params;
  if (!slugSchema.safeParse(slug).success) notFound();
  const draft = (await searchParams).draft === '1';
  const data = await courseAcademicReferences(slug, draft);
  if (!data) notFound();
  return <main className="content course-experience stack">
    <Link className="text-button" href={draft ? '/content-editor?workbook=' + slug : '/workbooks/' + slug}>Back to {data.title}</Link>
    <p className="eyebrow">KMOYBOX WORKBOOK STUDIO · {data.title}{draft && ' · Draft preview'}</p>
    <Heading title="References & Psychological Foundations" subtitle="Sources and evidence behind the course." />
    <section className="panel form-panel stack" aria-label="Education and evidence">
      <h2>How to read these references</h2>
      <p>Foundational theories provide conceptual frameworks. Empirical studies report findings from specific samples or settings. Reviews summarize a body of research, systematic reviews use defined search and selection methods, and meta-analyses combine quantitative results.</p>
      <p>Lesson exercises and reflections are original KMOYBOX educational materials. The Identity Reflection Assessment is a non-validated self-reflection tool.</p>
      <p>{academicDisclaimer}</p>
    </section>
    <section className="panel form-panel stack" aria-labelledby="bibliography">
      <h2 id="bibliography">Bibliography</h2>
      {data.references.length ? <ReferenceList references={data.references} preview={draft} /> : <p>No references available.</p>}
    </section>
  </main>;
}
