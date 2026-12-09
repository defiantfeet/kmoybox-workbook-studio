import { z } from 'zod';
import { bodyRegions } from '../becoming/body';
import { emotionList } from '../becoming/emotions';

const fieldId = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const label = z.string().trim().min(1).max(240);
const base = { id: fieldId, label };
const choices = z.array(z.object({ id: fieldId, label })).min(2).max(80)
  .refine(items => new Set(items.map(item => item.id)).size === items.length, 'Option IDs must be unique.');

export const exerciseField = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.enum(['short', 'journal', 'plan', 'emotions', 'body']) }),
  z.object({ ...base, kind: z.enum(['multiple', 'ranking']), options: choices, limit: z.number().int().min(1).max(20) }),
  z.object({ ...base, kind: z.literal('rating'), min: z.number().int().min(0).max(9), max: z.number().int().min(2).max(10) })
    .refine(item => item.min < item.max, 'The maximum must be greater than the minimum.'),
  z.object({ ...base, kind: z.literal('table'), columns: z.array(label).min(1).max(6),
    columnTypes: z.array(z.enum(['text', 'date', 'week'])).max(6).optional() })
    .refine(field => !field.columnTypes || field.columnTypes.length === field.columns.length, 'Set a type for each column.'),
]);
export type ExerciseField = z.infer<typeof exerciseField>;

export const activitySchema = z.object({
  id: z.uuid().transform(value => value.toLowerCase()), title: label, instructions: z.string().trim().max(3000).optional(),
  assessment: z.boolean().optional(),
  fields: z.array(exerciseField).min(1).max(20).refine(fields => new Set(fields.map(field => field.id)).size === fields.length,
    'Field IDs must be unique.'),
});
export type CourseActivity = z.infer<typeof activitySchema>;
export const activitiesSchema = z.array(activitySchema).max(12)
  .refine(items => new Set(items.map(item => item.id)).size === items.length, 'Exercise instance IDs must be unique.');
const plan = z.object({ goal: z.string().max(500), step: z.string().max(500), support: z.string().max(500),
  date: z.union([z.literal(''), z.iso.date()]) }).strict();
export type ExercisePlan = z.infer<typeof plan>;
const row = z.object({ id: z.uuid(), cells: z.array(z.string().max(500)).max(6) }).strict();
export type ExerciseRow = z.infer<typeof row>;
export type ExerciseValue = string | number | string[] | ExerciseRow[] | ExercisePlan;
export type ExerciseAnswers = Record<string, ExerciseValue>;
export type ExerciseAttempt = {
  course_slug: string; lesson_id: string; exercise_key: string; answers: ExerciseAnswers; version: number;
  updated_at?: string; completed_at?: string | null; completed_revision?: number | null;
};

function valueSchema(field: ExerciseField) {
  switch (field.kind) {
    case 'short': return z.string().max(500);
    case 'journal': return z.string().max(10000);
    case 'rating': return z.number().int().min(field.min).max(field.max);
    case 'plan': return plan;
    case 'emotions': return emotionList;
    case 'body': return z.array(z.enum(bodyRegions)).max(bodyRegions.length).refine(list => new Set(list).size === list.length);
    case 'multiple':
    case 'ranking': {
      const ids = new Set(field.options.map(option => option.id));
      return z.array(z.string()).max(field.limit).refine(list => new Set(list).size === list.length && list.every(id => ids.has(id)));
    }
    case 'table': return z.array(row).max(30).refine(list => new Set(list.map(item => item.id)).size === list.length
      && list.every(item => item.cells.length === field.columns.length && item.cells.every((cell, index) => {
        if (!cell) return true;
        const type = field.columnTypes?.[index];
        if (type === 'date') return z.iso.date().safeParse(cell).success;
        if (type === 'week') return /^(?:[1-9]|1[0-3])$/.test(cell);
        return true;
      })));
  }
}

export function exerciseAnswers(fields: ExerciseField[], raw: unknown, restore = false): ExerciseAnswers | null {
  const result = z.record(z.string(), z.unknown()).safeParse(raw);
  if (!result.success) return null;
  const answers: ExerciseAnswers = {};
  const definitions = new Map(fields.map(field => [field.id, field]));
  for (const [key, value] of Object.entries(result.data)) {
    const field = definitions.get(key);
    const parsed = field && valueSchema(field).safeParse(value);
    if (parsed && parsed.success) answers[key] = parsed.data;
    else if (!restore) return null;
  }
  if (new TextEncoder().encode(JSON.stringify(answers)).length > 120_000) return null;
  return answers;
}

export function hasExerciseResponse(value: unknown): boolean {
  if (typeof value === 'string') return Boolean(value.trim());
  if (typeof value === 'number' || value === true) return true;
  if (Array.isArray(value)) return value.some(hasExerciseResponse);
  return !!value && typeof value === 'object' && Object.entries(value)
    .some(([key, item]) => key !== 'id' && hasExerciseResponse(item));
}
