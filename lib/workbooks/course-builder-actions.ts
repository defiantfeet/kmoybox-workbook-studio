'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { ActionState } from '../actions';
import { demo } from '../session';
import { checkoutStripe } from '../payments/stripe';
import { liveCourseOffer } from '../payments/live-course';
import { imageType } from '../raster-image';
import { courseBuilder } from './course-builder-data';
import type { CourseRelease, CourseSettings } from './course-builder-model';
import { applyDemoCourseRelease, changeDemoWorkbooks } from './demo-store';
import { editorAccess } from './repository';
import { courseOutlineValid, courseSchema, moduleSchema, slugSchema, workbookSchema, type ModuleContent } from './schema';

const fail = (message: string): ActionState => ({ error: true, message });
const input = (form: FormData, key: string) => String(form.get(key) ?? '').trim();
const stale = 'Course drafts changed. Reload the builder and try again.';

export async function manageCourse(slug: string, version: number, _: ActionState, form: FormData): Promise<ActionState> {
  const parsed = z.enum(['settings', 'duplicate', 'publish', 'schedule', 'unpublish', 'archive', 'restore', 'cancel',
    'module-add', 'module-edit', 'module-up', 'module-down', 'lesson-up', 'lesson-down']).safeParse(input(form, 'command'));
  if (!parsed.success) return fail('Choose a course action.');
  const action = parsed.data;
  const current = await courseBuilder(slug);
  if (current.version !== version) return fail(stale);
  if (current.book.course_visibility === 'archived' && action !== 'restore' && action !== 'duplicate') {
    return fail('Restore this course before editing or publishing.');
  }
  let command: string = action;
  let settings: CourseSettings | undefined;
  let released: CourseRelease | undefined;
  let at: string | undefined;
  let image: string | undefined;
  let mime: string | null | undefined;
  let newSlug: string | undefined;
  const versions = Object.fromEntries(current.lessons.map(lesson => [lesson.id, lesson.edit_version]));
  const groups = current.groups.map(group => ({ ...group }));
  const patches = new Map<string, ModuleContent>();
  if (action === 'settings') {
    const book = workbookSchema.safeParse({ slug, title: input(form, 'title'), summary: input(form, 'summary') });
    const course = courseSchema.safeParse({
      ...current.settings.course, subtitle: input(form, 'subtitle'), category: input(form, 'category'),
      collection: input(form, 'collection'), volume: input(form, 'volume'),
      durationDays: Number(input(form, 'durationDays')), difficulty: input(form, 'difficulty'),
    });
    const dollars = input(form, 'price');
    const amount = Math.round(Number(dollars || '0') * 100);
    const stripePriceId = input(form, 'stripePriceId');
    if (!book.success || !course.success || (dollars && !/^\d{1,6}(\.\d{1,2})?$/.test(dollars))
      || (amount !== 0 && (amount < 50 || amount > 99999999 || !/^price_[a-zA-Z0-9_]{1,200}$/.test(stripePriceId)))) {
      return fail('Enter valid course details. Paid courses need a price of at least $0.50 and a Stripe Price ID.');
    }
    settings = { title: book.data.title, summary: book.data.summary, course: course.data, amount, stripePriceId: amount ? stripePriceId : null };
    const file = form.get('cover');
    if (file instanceof File && file.size) {
      if (file.size > 524288) return fail('Choose a cover image no larger than 512 KB.');
      const bytes = Buffer.from(await file.arrayBuffer());
      mime = imageType(bytes);
      if (!mime) return fail('Choose a PNG, JPEG, or WebP cover image.');
      image = bytes.toString('base64');
    }
  } else if (action === 'duplicate') {
    const target = slugSchema.safeParse(input(form, 'slug'));
    if (!target.success) return fail('Enter an unused URL name for the copy.');
    newSlug = target.data;
  } else if (action === 'publish' || action === 'schedule') {
    if (!courseOutlineValid(current.lessons.map(item => item.content))
      || current.lessons.some(item => !moduleSchema.safeParse(item.content).success)
      || groups.some(group => !current.lessons.some(item => item.content.chapterOrder === group.order))) {
      return fail('Give every module at least one complete lesson and give each lesson a unique position.');
    }
    if (action === 'schedule') {
      const date = input(form, 'releaseAt');
      const instant = Date.parse(date + 'Z');
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date) || !Number.isFinite(instant) || instant <= Date.now()) {
        return fail('Choose a future publication date and time in UTC.');
      }
      at = new Date(instant).toISOString();
    }
    if (current.settings.amount && !demo) {
      const production = process.env.VERCEL_ENV === 'production';
      const configured = production ? liveCourseOffer(slug) : null;
      const stripe = checkoutStripe(production);
      const priceId = current.settings.stripePriceId;
      if (!stripe || !priceId || (production && !configured?.prices.includes(priceId))) {
        return fail('Configure the Stripe price before releasing a paid course.');
      }
      try {
        const price = await stripe.prices.retrieve(priceId);
        if (price.livemode !== production || !price.active || price.type !== 'one_time' || price.currency !== 'usd'
          || price.unit_amount !== current.settings.amount || (configured && price.product !== configured.product)) {
          return fail('The Stripe price must be active and match the course and saved USD price.');
        }
      } catch {
        return fail('The Stripe price could not be verified.');
      }
    }
    released = {
      settings: current.settings,
      lessons: current.lessons.map(item => ({ id: item.id, content: item.content, revision: item.edit_version })),
    };
  } else if (action.startsWith('module-') || action.startsWith('lesson-')) {
    command = 'outline';
    if (action.startsWith('module-')) {
      const index = groups.findIndex(group => group.id === input(form, 'id'));
      const title = input(form, 'title');
      if (action === 'module-add' || action === 'module-edit') {
        if (!title || title.length > 120) return fail('Enter a module title.');
        if (action === 'module-add') {
          const order = Math.max(0, ...groups.map(item => item.order)) + 1;
          if (order > 999) return fail('The course has reached the module limit.');
          groups.push({ id: crypto.randomUUID(), title, order });
        } else {
          if (index < 0) return fail(stale);
          groups[index].title = title;
          for (const item of current.lessons.filter(item => item.content.chapterOrder === groups[index].order)) {
            patches.set(item.id, { ...item.content, chapter: title });
          }
        }
      } else {
        const other = index + (action === 'module-up' ? -1 : 1);
        if (index < 0 || !groups[other]) return fail(stale);
        const left = groups[index];
        const right = groups[other];
        for (const item of current.lessons) {
          if (item.content.chapterOrder === left.order) patches.set(item.id, { ...item.content, chapterOrder: right.order });
          if (item.content.chapterOrder === right.order) patches.set(item.id, { ...item.content, chapterOrder: left.order });
        }
        [left.order, right.order] = [right.order, left.order];
        groups.sort((a, b) => a.order - b.order);
      }
    } else {
      const lesson = current.lessons.find(item => item.id === input(form, 'id'));
      if (!lesson) return fail(stale);
      const inGroup = current.lessons.filter(item => item.content.chapterOrder === lesson.content.chapterOrder);
      const index = inGroup.indexOf(lesson);
      const other = index + (action === 'lesson-up' ? -1 : 1);
      if (!inGroup[other]) return fail(stale);
      [inGroup[index], inGroup[other]] = [inGroup[other], inGroup[index]];
      inGroup.forEach((item, i) => patches.set(item.id, { ...item.content, order: i + 1 }));
    }
  }

  if (demo) {
    const saved = await changeDemoWorkbooks(state => {
      const book = state.books.find(item => item.slug === slug);
      if (!book?.course) return false;
      const builders = state.builders ??= {};
      const builder = builders[slug] ??= { version: 0, draft: null, groups: null, release_at: null };
      if (builder.version !== version) return false;
      const units = state.modules.filter(item => item.workbook_slug === slug && item.draft);
      if (units.length !== current.lessons.length || units.some(item => item.edit_version !== versions[item.id])) return false;
      if (settings) {
        if (image && mime) {
          const id = crypto.randomUUID();
          (state.covers ??= {})[id] = { mime, image, slug };
          settings.course.coverId = id;
        }
        builder.draft = settings;
      } else if (newSlug) {
        if (state.books.some(item => item.slug === newSlug)) return false;
        const course = { ...current.settings.course };
        const cover = course.coverId && state.covers?.[course.coverId];
        if (cover) {
          course.coverId = crypto.randomUUID();
          (state.covers ??= {})[course.coverId] = { ...cover, slug: newSlug };
        }
        state.books.push({ slug: newSlug, title: current.settings.title.slice(0, 115) + ' copy', summary: current.settings.summary,
          course, sample: false });
        for (const item of units) state.modules.push({ ...item, id: crypto.randomUUID(), workbook_slug: newSlug,
          revision: 0, published: null, edit_version: 1 });
        builders[newSlug] = { version: 0, draft: current.settings.amount ? {
          ...current.settings, title: current.settings.title.slice(0, 115) + ' copy', course, stripePriceId: null,
        } : null, groups, release_at: null };
      } else if (command === 'outline') {
        builder.groups = groups;
        for (const item of units) {
          const content = patches.get(item.id);
          if (!content || JSON.stringify(item.draft) === JSON.stringify(content)) continue;
          item.draft = content;
          item.edit_version = (item.edit_version ?? 1) + 1;
        }
      } else if (released && at) {
        builder.release = released;
        builder.release_at = at;
      } else {
        if (released) applyDemoCourseRelease(state, slug, released);
        if (action === 'archive') book.course_visibility = 'archived';
        if (action === 'restore' || action === 'unpublish') book.course_visibility = 'unpublished';
        builder.release = undefined;
        builder.release_at = null;
      }
      builder.version++;
      return true;
    });
    if (!saved) return fail(newSlug ? 'That course URL is in use or the draft changed.' : stale);
  } else {
    const { client } = await editorAccess();
    const result = await client.rpc('course_builder_command', {
      book_slug: slug, expected: version, command,
      payload: settings ? { ...settings, image, mime } : { slug: newSlug, at, versions, groups,
        patches: Array.from(patches, ([id, content]) => ({ id, content })) },
    });
    if (result.error?.code === '23505') return fail('The course URL or Stripe Price is already in use.');
    if (result.error) return fail('The course action could not be saved. Check the draft and try again.');
    if (!result.data) return fail(newSlug ? 'That course URL is already in use.' : stale);
  }
  revalidatePath('/content-editor');
  revalidatePath('/workbooks');
  revalidatePath('/workbooks/' + slug);
  if (newSlug) redirect('/content-editor?workbook=' + newSlug);
  const messages: Record<string, string> = {
    publish: 'Course published.', schedule: 'Publication scheduled.', unpublish: 'Course unpublished.',
    archive: 'Course archived.', restore: 'Course restored as unpublished.', cancel: 'Schedule canceled.',
    settings: 'Course details saved.', outline: 'Course outline saved.',
  };
  return { message: messages[command] ?? 'Course saved.' };
}
