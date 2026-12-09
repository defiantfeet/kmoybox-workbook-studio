import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
const https = z.url({ protocol: /^https$/ }).max(400);
export const evidenceLabels = {
  theory: 'Foundational theory or clinical framework',
  empirical: 'Peer-reviewed empirical research',
  review: 'Peer-reviewed review or research roadmap',
  systematic: 'Systematic review',
  meta: 'Meta-analysis',
};
export const academicReferenceSchema = z.object({
  id: text(64).regex(/^[a-z0-9-]+$/),
  authors: z.array(text(160)).min(1).max(120),
  year: z.number().int().min(1600).max(2100),
  title: text(500),
  kind: z.enum(['book', 'journal', 'chapter']),
  container: text(300),
  edition: text(40).optional(),
  editors: text(400).optional(),
  publisher: text(200).optional(),
  volume: text(20).optional(),
  issue: text(20).optional(),
  pages: text(40).optional(),
  doi: text(200).regex(/^10\.\d{4,9}\/[A-Za-z0-9._;()/:-]+$/i).optional(),
  url: https.optional(),
  verificationSource: https.optional(),
  verifiedOn: z.iso.date().optional(),
  reviewRequired: z.boolean().optional(),
  evidence: z.enum(['theory', 'empirical', 'review', 'systematic', 'meta']),
}).superRefine((item, ctx) => {
  if (!item.reviewRequired && (!item.verifiedOn || !item.verificationSource || (!item.doi && !item.url)
    || (item.kind === 'journal' && (!item.volume || !item.pages))
    || (item.kind === 'chapter' && (!item.pages || !item.publisher)))) {
    ctx.addIssue({ code: 'custom', message: 'Complete the publication and verification details or flag this source for review.' });
  }
});
export type AcademicReference = z.infer<typeof academicReferenceSchema>;
export const academicBibliographySchema = z.array(academicReferenceSchema).max(35);
export const academicFoundationSchema = z.object({
  title: text(180),
  note: text(1200),
  references: z.array(academicReferenceSchema).min(1).max(12),
});
export type AcademicFoundation = z.infer<typeof academicFoundationSchema>;
export const academicFoundationsSchema = z.array(academicFoundationSchema).max(8);

export const academicDisclaimer = 'KMOYBOX educational materials draw upon established psychological theories and published research. However, individual KMOYBOX workbooks, exercises and self-reflection assessments have not necessarily undergone independent clinical validation. These resources are intended for education and personal development and are not substitutes for psychotherapy, diagnosis or individualized mental health treatment.';

export function publicReference(item: AcademicReference) {
  return !item.reviewRequired && Boolean(item.verifiedOn && item.verificationSource);
}

export function referenceKey(item: AcademicReference) {
  return item.doi?.toLowerCase() ?? item.title.toLowerCase() + ':' + item.year;
}

export function orderReferences(references: AcademicReference[]) {
  return [...new Map(references.map(item => [referenceKey(item), item])).values()]
    .sort((a, b) => a.authors[0].localeCompare(b.authors[0]) || a.year - b.year || a.title.localeCompare(b.title));
}

export function inlineReferences(references: AcademicReference[]) {
  const surname = (author: string) => author.split(',')[0];
  return orderReferences(references).filter(publicReference).map(({ authors, year }) => {
    const name = authors.length === 1 ? surname(authors[0]) : authors.length === 2 ? authors.map(surname).join(' & ') : surname(authors[0]) + ' et al.';
    return name + ', ' + year;
  }).join('; ');
}
