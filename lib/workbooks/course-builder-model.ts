import type { Course, ModuleContent } from './schema';

export type CourseGroup = { id: string; title: string; order: number };
export type CourseSettings = { title: string; summary: string; course: Course; amount: number; stripePriceId?: string | null };
export type CourseRelease = {
  settings: CourseSettings | null;
  lessons: { id: string; content: ModuleContent; revision: number }[];
};
export type CourseBuilderState = {
  version: number;
  draft: CourseSettings | null;
  groups: CourseGroup[] | null;
  release_at: string | null;
};
export function inferredGroups(lessons: ModuleContent[]): CourseGroup[] {
  return Array.from(Map.groupBy(lessons, item => item.chapterOrder), ([order, items]) => ({
    id: String(order), order, title: items[0].chapter,
  })).sort((a, b) => a.order - b.order);
}
