import { z } from 'zod';
import { academicBibliographySchema, academicFoundationsSchema } from './academic-schema';
import { activitiesSchema } from './exercise-schema';
import { richTextSchema } from './rich-text';
import { findModule } from '../becoming/catalog';

export const slugSchema = z.string().trim().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and single hyphens.');
const title = z.string().trim().min(1).max(120);
const prompt = z.string().trim().min(1).max(600);
const id = z.uuid();
const block = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('lesson'), body: z.string().trim().min(1).max(6000), rich: richTextSchema.optional() }),
  z.object({ id, kind: z.literal('reflection'), prompt, guided: z.literal(true).optional() }),
  z.object({ id, kind: z.literal('choice'), prompt, options: z.array(z.object({ id, label: title })).min(2).max(8) }),
  z.object({ id, kind: z.literal('rating'), prompt, max: z.number().int().min(2).max(10), low: title, high: title }),
  z.object({ id, kind: z.literal('goal'), prompt }),
]);

export const courseSchema = z.object({
  category: z.string().trim().max(120).optional(),
  coverId: z.uuid().optional(),
  subtitle: z.string().trim().min(1).max(160),
  collection: title,
  volume: z.string().trim().min(1).max(20),
  durationDays: z.number().int().min(1).max(999),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']),
});
export type Course = z.infer<typeof courseSchema>;

const courseLessonSchema = z.object({
  required: z.boolean().optional(),
  objective: z.string().trim().min(1).max(500),
  durationMinutes: z.number().int().min(1).max(180),
  activities: activitiesSchema.optional(),
  bibliography: academicBibliographySchema.optional(),
  foundations: academicFoundationsSchema.optional(),
  growthTool: slugSchema.refine(slug => !!findModule(slug), 'Choose an existing Personal Growth tool.'),
  affirmation: z.string().trim().min(1).max(500),
});

export const moduleSchema = z.object({
  format: z.literal(1),
  title,
  chapter: title,
  chapterOrder: z.number().int().min(1).max(999),
  order: z.number().int().min(1).max(999),
  courseLesson: courseLessonSchema.optional(),
  blocks: z.array(block).min(1).max(24),
}).superRefine(({ blocks, courseLesson }, ctx) => {
  if (courseLesson && (!blocks.some(item => item.kind === 'lesson')
    || !blocks.some(item => item.kind === 'reflection' && item.guided)
    || !blocks.some(item => item.kind === 'reflection' && !item.guided)
    || !blocks.some(item => item.kind === 'goal'))) {
    ctx.addIssue({ code: 'custom', path: ['blocks'], message: 'Add educational content, a guided exercise, a reflection prompt, and an action assignment.' });
  }
  if (new Set(blocks.map(item => item.id)).size !== blocks.length) {
    ctx.addIssue({ code: 'custom', path: ['blocks'], message: 'Block IDs must be unique.' });
  }
  blocks.forEach((item, index) => {
    if (item.kind === 'choice' && (new Set(item.options.map(option => option.id)).size !== item.options.length
      || new Set(item.options.map(option => option.label.toLowerCase())).size !== item.options.length)) {
      ctx.addIssue({ code: 'custom', path: ['blocks', index, 'options'], message: 'Each choice needs a distinct option.' });
    }
  });
});

export const workbookSchema = z.object({ slug: slugSchema, title, summary: z.string().trim().min(1).max(500) });
export type ModuleContent = z.infer<typeof moduleSchema>;
export type Block = z.infer<typeof block>;
export type Exercise = Exclude<Block, { kind: 'lesson' }>;
export type WorkbookMetadata = z.infer<typeof workbookSchema>;
export type WorkbookRecord = WorkbookMetadata & { sample: boolean; course?: Course | null; course_visibility?: 'available' | 'unpublished' | 'archived' };
export type WorkbookOffer = WorkbookRecord & {
  requires_purchase: boolean; unlocked: boolean; owned: boolean; amount: number | null; currency: string | null;
};
export type ModuleRecord = {
  id: string; workbook_slug: string; draft?: ModuleContent; published: ModuleContent | null; revision: number; edit_version?: number;
};
export type GoalAnswer = { goal: string; step: string; date: string };
export type AnswerValue = string | GoalAnswer;
export type ModuleProgress = { module_id: string; revision: number; write_version?: number; completed_at?: string | null; answers: Record<string, AnswerValue>; completed: boolean; updated_at: string };

export function ordered<T extends { id: string; content: ModuleContent }>(items: T[]) {
  return [...items].sort((a, b) => a.content.chapterOrder - b.content.chapterOrder
    || a.content.chapter.localeCompare(b.content.chapter) || a.content.order - b.content.order || a.id.localeCompare(b.id));
}

export function courseOutlineValid(lessons: ModuleContent[]) {
  if (!lessons.length || lessons.some(lesson => !lesson.courseLesson)
    || !lessons.some(lesson => lesson.courseLesson?.required !== false)) return false;
  const groups = Map.groupBy(lessons, lesson => lesson.chapterOrder);
  return [...groups.values()].every(group => group.every(lesson => lesson.chapter === group[0].chapter)
    && new Set(group.map(lesson => lesson.order)).size === group.length);
}

export function readAnswers(content: ModuleContent, form: FormData) {
  const answers: Record<string, AnswerValue> = {};
  let complete = true;
  for (const item of content.blocks) {
    if (item.kind === 'lesson') continue;
    const read = (key: string) => String(form.get(key) ?? '').trim();
    if (item.kind === 'goal') {
      const goal = read(item.id + '.goal');
      const step = read(item.id + '.step');
      const date = read(item.id + '.date');
      if (goal.length > 500 || step.length > 500 || (date && !z.iso.date().safeParse(date).success)) {
        return { ok: false, error: 'Check the goal, first step, and target date.' } as const;
      }
      if (goal || step || date) answers[item.id] = { goal, step, date };
      if (!goal || !step) complete = false;
      continue;
    }
    const answer = read(item.id);
    if (!answer) {
      complete = false;
      continue;
    }
    const valid = item.kind === 'reflection' ? answer.length <= 2000
      : item.kind === 'choice' ? item.options.some(option => option.id === answer)
      : /^\d+$/.test(answer) && Number(answer) >= 1 && Number(answer) <= item.max;
    if (!valid) return { ok: false, error: 'Check the response to “' + item.prompt + '”.' } as const;
    answers[item.id] = answer;
  }
  return { ok: true, answers, complete } as const;
}
