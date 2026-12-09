import 'server-only';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import PDFDocument from 'pdfkit';
import type { ExerciseAnswers, ExerciseField } from './exercise-schema';
import { growthPlanGroups, growthPlanTitle } from './growth-plan';

const navy = '#2f3b4b';
const rose = '#804c60';
const line = '#e9dfda';
const displayDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'America/Los_Angeles' });

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function documentUnavailable() {
  return new Response(null, { status: 404, headers: privateHeaders });
}

function pdf(title: string, landscape = false) {
  const doc = new PDFDocument({ size: 'LETTER', layout: landscape ? 'landscape' : 'portrait', margin: 54,
    info: { Author: 'KMOYBOX', Title: title } });
  doc.registerFont('Studio text', readFileSync(join(process.cwd(), 'assets/fonts/noto-sans-latin.woff')));
  doc.registerFont('Studio display', readFileSync(join(process.cwd(),
    'node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff')));
  return doc.font('Studio text');
}

function download(doc: PDFKit.PDFDocument, filename: string) {
  doc.end();
  return new Response(Readable.toWeb(doc) as ReadableStream<Uint8Array>, {
    headers: {
      ...privateHeaders,
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="' + filename + '"',
    },
  });
}

export function growthPlanPdf(slug: string, title: string, fields: ExerciseField[], answers: ExerciseAnswers) {
  const doc = pdf(growthPlanTitle);
  for (const [index, group] of growthPlanGroups(fields).entries()) {
    if (index) doc.addPage();
    doc.fillColor(rose).fontSize(12).text('KMOYBOX  /  WORKBOOK STUDIO', { characterSpacing: 1.2 }).moveDown(0.7);
    doc.font('Studio display').fillColor(navy).fontSize(30).text(growthPlanTitle).font('Studio text').moveDown(0.3);
    doc.fontSize(11).text(title + '  /  Private workbook plan').moveDown(1);
    doc.moveTo(54, doc.y).lineTo(doc.page.width - 54, doc.y).strokeColor(line).stroke();
    doc.moveDown(0.6).fillColor(rose).fontSize(17).text(group.label).moveDown(0.4);
    for (const field of group.fields) {
      if (doc.y > doc.page.height - 120) doc.addPage();
      doc.fillColor(rose).fontSize(11).text(field.label).moveDown(0.25);
      doc.fillColor(navy).fontSize(11);
      const value = answers[field.id];
      if (field.kind === 'table' && Array.isArray(value)) {
        for (const row of value) {
          if (typeof row === 'string' || !row.cells.some(cell => cell.trim())) continue;
          if (doc.y > doc.page.height - 110) doc.addPage();
          for (const [index, cell] of row.cells.entries()) {
            if (cell.trim()) doc.text(field.columns[index] + ': ' + cell, { indent: 10 });
          }
          doc.moveDown(0.35);
        }
        if (!value.some(row => typeof row !== 'string' && row.cells.some(cell => cell.trim()))) doc.text('—');
      } else {
        doc.text(typeof value === 'string' && value.trim() ? value : '—');
      }
      doc.moveDown(0.65);
    }
    doc.moveDown(0.4);
  }
  return download(doc, slug + '-90-day-growth-plan.pdf');
}

export function certificatePdf({ slug, course, name, completedAt, identifier, sample }: {
  slug: string; course: string; name: string; completedAt: string; identifier: string; sample: boolean;
}) {
  const doc = pdf('KMOYBOX Certificate of Completion', true);
  const width = doc.page.width - 108;
  const center = (value: string, size: number, color = navy) => doc.fillColor(color).fontSize(size)
    .text(value, 54, doc.y, { width, align: 'center' });
  doc.lineWidth(1).strokeColor(rose).rect(28, 28, doc.page.width - 56, doc.page.height - 56).stroke();
  doc.lineWidth(0.6).strokeColor(line).rect(35, 35, doc.page.width - 70, doc.page.height - 70).stroke();
  doc.y = 67;
  center('K M O Y B O X', 16, rose).moveDown(0.4);
  center('W O R K B O O K   S T U D I O', 9, rose).moveDown(1.1);
  doc.font('Studio display');
  center('Certificate of Completion', 43).font('Studio text').moveDown(0.4);
  center(sample ? 'DEMONSTRATION CERTIFICATE' : 'Presented to', 12, rose).moveDown(0.55);
  center(name, 29).moveDown(0.38);
  center('For completing all 21 required lessons in', 12).moveDown(0.36);
  center(course, 23, rose).moveDown(0.6);
  center('Completed ' + displayDate.format(new Date(completedAt)), 12).moveDown(0.35);
  center('Certificate ID  ' + identifier, 10).moveDown(1.3);
  center('Recognition of completion of a non-accredited personal development program.', 10);
  center('This certificate does not confer a professional qualification.', 10);
  return download(doc, slug + '-certificate.pdf');
}
