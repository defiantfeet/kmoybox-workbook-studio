import type { CourseOutlineLesson } from './course-learning';
import type { WorkbookRecord } from './schema';

export type CourseOffer = Pick<WorkbookRecord, 'slug' | 'title' | 'summary' | 'course'> & {
  publicLanding: boolean; introduction: string; paid: boolean; regularAmount: number; amount: number;
  purchasable: boolean; fullAccess: boolean; conversionHeading: string; conversionBody: string; purchaseButton: string;
  lessons: (CourseOutlineLesson & { free: boolean })[];
};

export const previewLessonId = 'b7b00100-62d9-46ba-a8fd-000000000000';
export const beyondTheBoxCommerce = {
  paid: true, free_lessons: [previewLessonId], regular_amount: 1999, promo_amount: 999,
  conversion_heading: "You've Taken the First Step Beyond the Box.",
  conversion_body: "You've started exploring the expectations, roles and beliefs that shape your identity. Continue your journey to discover your personal values, challenge limiting beliefs, strengthen your boundaries and create an intentional vision for your future.",
  purchase_button: 'Unlock My Full Journey',
};
export const priceLabel = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

export const courseFeatures = [
  'Interactive personal growth exercises',
  'Private journaling and progress tracking',
];
export const beyondTheBoxFeatures = [
  'Seven comprehensive personal growth modules in total',
  'Interactive psychological reflection exercises',
  'Private journaling and progress tracking',
  'Initial and final self-reflection comparison',
  'A personalized 90-day growth plan',
  'A downloadable certificate of completion',
];

export const manifestoId = 'b7b00101-62d9-46ba-a8fd-000000000005';
