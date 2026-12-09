import { beyondTheBoxIdentityReflection } from '../../content/beyond-the-box';
import type { CourseActivity, ExerciseAnswers } from './exercise-schema';

export const identityReflectionTitle = 'Identity Reflection Assessment';
export const identityReflectionNotice = 'A non-validated personal reflection tool.';
export const identityReflectionScale = beyondTheBoxIdentityReflection.scale;
export const identityReflectionIds = {
  initial: 'b7b00101-62d9-46ba-a8fd-000000000001',
  final: 'b7b00101-62d9-46ba-a8fd-000000000002',
} as const;
export type IdentityReflectionPhase = keyof typeof identityReflectionIds;

export function identityReflectionPhase(slug: string, key: string): IdentityReflectionPhase | undefined {
  if (slug !== 'beyond-the-box') return;
  if (key === 'custom:' + identityReflectionIds.initial) return 'initial';
  if (key === 'custom:' + identityReflectionIds.final) return 'final';
}

export function identityReflectionActivity(phase: IdentityReflectionPhase): CourseActivity {
  return {
    id: identityReflectionIds[phase], title: identityReflectionTitle + (phase === 'initial' ? ' (Initial)' : ' (Final)'),
    instructions: 'Select the response that best describes how you see yourself today. This activity is optional.',
    assessment: true,
    fields: beyondTheBoxIdentityReflection.statements.map((label, index) => ({ id: 'statement-' + (index + 1), label, kind: 'rating', min: 1, max: 5 })),
  };
}

export function reflectionRatings(answers?: ExerciseAnswers) {
  const ratings: number[] = [];
  for (let index = 1; index <= 10; index++) {
    const answer = answers?.['statement-' + index];
    if (typeof answer !== 'number' || !Number.isInteger(answer) || answer < 1 || answer > 5) return;
    ratings.push(answer);
  }
  return ratings;
}

export const identityReflectionJournal: CourseActivity = {
  id: 'b7b00101-62d9-46ba-a8fd-000000000003',
  title: 'Reflect on your journey',
  fields: beyondTheBoxIdentityReflection.prompts.map((label, index) => ({ id: 'prompt-' + (index + 1), label, kind: 'journal' })),
};

export function identityReflectionHref(lesson: string, phase: IdentityReflectionPhase) {
  return '/workbooks/beyond-the-box?module=' + lesson + '&activity=custom%3A' + identityReflectionIds[phase];
}

export function identityReflectionScore(ratings?: number[]) {
  if (!ratings) return;
  const total = ratings.reduce((sum, value) => sum + value, 0);
  return {
    total,
    average: total / ratings.length,
    categories: beyondTheBoxIdentityReflection.categories.map(category =>
      category.questions.reduce((sum, question) => sum + ratings[question - 1], 0) / category.questions.length),
  };
}
