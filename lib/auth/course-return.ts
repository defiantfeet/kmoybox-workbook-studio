import { slugSchema } from '../workbooks/schema';

export function courseReturn(slug: unknown, unlock = false) {
  const course = slugSchema.safeParse(slug);
  return course.success ? '/workbooks/' + course.data + (unlock ? '?upgrade=1' : '?learn=1') : '/';
}
