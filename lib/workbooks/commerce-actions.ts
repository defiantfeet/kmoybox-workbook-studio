'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionState } from '../actions';
import { editorAccess, editorLibrary } from './repository';

const dollars = z.string().regex(/^\d{1,6}(?:\.\d{1,2})?$/).transform(value => Math.round(Number(value) * 100))
  .pipe(z.number().int().min(50).max(99999999));
const price = z.string().regex(/^price_[a-zA-Z0-9_]+$/).max(200);
const utc = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).transform(value => value + ':00Z').pipe(z.iso.datetime());

export async function saveCourseCommerce(slug: string, _: ActionState, form: FormData): Promise<ActionState> {
  const error = (message: string) => ({ message, error: true });
  const { client } = await editorAccess();
  const library = await editorLibrary(slug);
  if (!library.books.some(book => book.slug === slug && book.course)) return error('Course unavailable.');
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const paid = field('type') === 'paid';
  const regular = dollars.safeParse(field('regular') || '19.99');
  const promo = dollars.optional().safeParse(field('promo') || undefined);
  const regularPrice = price.optional().safeParse(field('regular_price') || undefined);
  const promoPrice = price.optional().safeParse(field('promo_price') || undefined);
  const start = utc.optional().safeParse(field('start') || undefined);
  const end = utc.optional().safeParse(field('end') || undefined);
  if (!regular.success || !promo.success || !regularPrice.success || !promoPrice.success || !start.success || !end.success
    || (promo.data && promo.data >= regular.data) || Boolean(start.data) !== Boolean(end.data)
    || (start.data && end.data && (!promo.data || !promoPrice.data || start.data >= end.data))) {
    return error('Check prices, Stripe test Price IDs, and the UTC promotion window.');
  }
  const choices = new Set(form.getAll('lessons').map(String));
  const chapters = new Set(form.getAll('modules').map(String));
  const freeLessons = library.modules.filter(item => choices.has(item.id) ||
    (item.draft && chapters.has(String(item.draft.chapterOrder)))).map(item => item.id);
  if (freeLessons.length > 500) return error('Select up to 500 free lessons.');
  const copy = { introduction: field('introduction'), conversion_heading: field('heading'),
    conversion_body: field('body'), purchase_button: field('button') };
  if (copy.introduction.length > 3000 || copy.conversion_heading.length > 180 || copy.conversion_body.length > 3000
    || copy.purchase_button.length > 100) return error('Check the length of the course copy.');
  const saved = await client.from('course_commerce').upsert({
    slug, paid, free_lessons: freeLessons, public_landing: form.has('public'),
    regular_amount: regular.data, regular_price: regularPrice.data ?? null, promo_amount: promo.data ?? null,
    promo_price: promoPrice.data ?? null, promo_start: start.data ?? null, promo_end: end.data ?? null, ...copy,
  });
  if (saved.error) return error('Course pricing and access could not be saved.');
  revalidatePath('/content-editor');
  revalidatePath('/workbooks/' + slug);
  return { message: 'Course pricing and access settings saved.' };
}
