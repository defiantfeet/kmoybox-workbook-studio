import { z } from 'zod';

export const richTextSchema = z.array(z.object({
  kind: z.enum(['paragraph', 'heading', 'bullet', 'numbered']),
  runs: z.array(z.object({
    text: z.string().max(6000),
    bold: z.literal(true).optional(),
    italic: z.literal(true).optional(),
  })).max(100),
})).max(100).refine(lines => lines.reduce((total, line) =>
  total + line.runs.reduce((length, run) => length + run.text.length, 0), 0) <= 6000, 'Keep educational content under 6,000 characters.');

export type RichText = z.infer<typeof richTextSchema>;
