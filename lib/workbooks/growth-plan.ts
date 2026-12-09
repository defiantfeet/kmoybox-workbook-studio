import type { CourseActivity, ExerciseField } from './exercise-schema';

export const growthPlanId = 'b7b00101-62d9-46ba-a8fd-000000000004';
export const growthPlanKey = 'custom:' + growthPlanId;
export const growthPlanTitle = '90-Day Personal Growth Plan';

export function growthPlanActivity(): CourseActivity {
  const fields: ExerciseField[] = [1, 2, 3].flatMap((number): ExerciseField[] => {
    const prefix = 'goal-' + number + '-';
    return [
      { id: prefix + 'statement', label: 'What do you want to accomplish?', kind: 'short' },
      { id: prefix + 'value', label: 'Which personal value does this goal support?', kind: 'short' },
      { id: prefix + 'weekly', label: 'Weekly actions', kind: 'table', columns: ['Week (1–13)', 'Action to take'], columnTypes: ['week', 'text'] },
      { id: prefix + 'milestones', label: 'Milestones', kind: 'table', columns: ['Milestone', 'Target date'], columnTypes: ['text', 'date'] },
      { id: prefix + 'support', label: 'Anticipated obstacles and support resources', kind: 'table', columns: ['Obstacle', 'Support person, resource, or response'] },
      { id: prefix + 'reviews', label: 'Review dates', kind: 'table', columns: ['Review date', 'What to review'], columnTypes: ['date', 'text'] },
    ];
  });
  return { id: growthPlanId, title: growthPlanTitle, instructions: 'Choose three goals that reflect your values. Add weekly actions and schedule reviews across the next 90 days.', fields };
}

export function growthPlanGroups(fields: ExerciseField[]) {
  return [1, 2, 3].map(number => ({
    label: 'Goal ' + number,
    fields: fields.filter(field => field.id.startsWith('goal-' + number + '-')),
  }));
}

export function growthPlanHref(slug: string, lesson: string) {
  return '/workbooks/' + slug + '?module=' + lesson + '&activity=' + encodeURIComponent(growthPlanKey);
}

export function growthPlanPdfPath(slug: string, lesson: string) {
  return '/course-documents/' + slug + '/growth-plan?lesson=' + lesson;
}
