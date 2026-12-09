import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { beyondTheBoxDraft } from '../lib/workbooks/course-draft';
import { identityReflectionHref, identityReflectionIds } from '../lib/workbooks/identity-reflection';

test('Identity Reflection validates submissions and keeps both phases private and immutable', async ({ browser }) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  test.skip(!url || !key || !secret, 'Local Supabase test credentials are required.');
  if (!url || !key || !secret || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Use an isolated loopback database for this test.');
  }
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const service = createClient(url, secret, options);
  const { book, drafts } = beyondTheBoxDraft();
  const initial = drafts[0];
  const final = drafts.at(-1)!;
  const slug = book.slug;
  const existing = await service.from('engine_workbooks').select('slug').eq('slug', slug).maybeSingle();
  expect(existing.error).toBeNull();
  expect(existing.data, 'Use a local test database without an existing Beyond the Box course.').toBeNull();
  const users: string[] = [];
  const logins: { email: string; password: string }[] = [];
  let fixtureCreated = false;

  try {
    const seed = await service.from('engine_workbooks').insert(book);
    expect(seed.error).toBeNull();
    fixtureCreated = true;
    const lessons = [initial, final].map(item => ({ id: item.id, workbook_slug: slug, content: item.draft }));
    expect((await service.from('engine_module_drafts').insert(lessons)).error).toBeNull();
    expect((await service.from('engine_modules').insert(lessons.map(item => ({ ...item, revision: 1 })))).error).toBeNull();

    const customers = [];
    for (let i = 0; i < 2; i++) {
      const email = crypto.randomUUID() + '@example.test';
      const password = 'Synthetic-' + crypto.randomUUID();
      logins.push({ email, password });
      const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
      expect(created.error).toBeNull();
      users.push(created.data.user!.id);
      const client = createClient(url, key, options);
      expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
      customers.push(client);
    }
    const [owner, other] = customers;
    const response = (value: number) => Object.fromEntries(Array.from({ length: 10 }, (_, index) => ['statement-' + (index + 1), value]));
    const initialArgs = { book_slug: slug, lesson: initial.id, content_revision: 1,
      instance: 'custom:' + identityReflectionIds.initial, expected: 0, response: response(2), submission: crypto.randomUUID() };
    const finalArgs = { ...initialArgs, lesson: final.id,
      instance: 'custom:' + identityReflectionIds.final, response: response(4), submission: crypto.randomUUID() };

    const outOfRange = await owner.rpc('submit_course_exercise', { ...initialArgs, response: response(6) });
    expect(outOfRange.error?.code).toBe('23514');
    const incomplete = await owner.rpc('submit_course_exercise', { ...initialArgs, response: { 'statement-1': 1 } });
    expect(incomplete.data?.status).toBe('invalid');
    const first = await owner.rpc('submit_course_exercise', { ...initialArgs, expected: 1 });
    expect(first.error).toBeNull();
    expect(first.data).toMatchObject({ status: 'saved', assessmentCount: 1 });
    const retake = { ...initialArgs, expected: first.data.version, response: response(5), submission: crypto.randomUUID() };
    expect((await owner.rpc('submit_course_exercise', retake)).data?.assessmentCount).toBe(2);
    expect((await owner.rpc('submit_course_exercise', retake)).data?.assessmentCount).toBe(2);

    expect((await owner.rpc('submit_course_exercise', finalArgs)).error?.code).toBe('23514');
    const answers = Object.fromEntries(final.draft.blocks.flatMap(block => {
      if (block.kind === 'reflection') return [[block.id, 'Synthetic response']];
      return [];
    })) as Record<string, unknown>;
    const goal = final.draft.blocks.find(block => block.kind === 'goal')!;
    answers[goal.id] = { goal: 'Synthetic goal', step: 'Synthetic step', date: '' };
    expect((await owner.rpc('save_course_lesson', {
      book_slug: slug, lesson: final.id, content_revision: 1, expected: 0, response: answers,
      complete: true, valid_complete: true,
    })).data?.completed).toBe(true);
    expect((await owner.rpc('submit_course_exercise', finalArgs)).data?.assessmentCount).toBe(1);

    const own = await owner.from('course_assessment_attempts').select('exercise_key,answers').order('submitted_at');
    expect(own.error).toBeNull();
    expect(own.data?.map(row => row.answers['statement-1'])).toEqual([2, 5, 4]);
    expect(own.data?.map(row => row.exercise_key)).toEqual([initialArgs.instance, initialArgs.instance, finalArgs.instance]);
    expect((await other.from('course_assessment_attempts').select('*').eq('user_id', users[0])).data).toEqual([]);
    expect((await other.rpc('export_workbook_activity')).data?.courseAssessments).toEqual([]);
    expect((await other.rpc('submit_course_exercise', { ...initialArgs, response: response(1) })).data?.assessmentCount).toBe(1);
    expect((await owner.from('course_assessment_attempts').select('*')).data).toHaveLength(3);

    const base = new URL(process.env.STUDIO_AUTH_TEST_URL ?? 'http://localhost:3000');
    const prefix = base.pathname.replace(/\/$/, '');
    const assessmentPath = prefix + identityReflectionHref(initial.id, 'initial');
    const contexts = await Promise.all(logins.map(() => browser.newContext()));
    try {
      const pages = await Promise.all(contexts.map(context => context.newPage()));
      await Promise.all(pages.map(async (page, index) => {
        await page.goto(prefix + '/login');
        await page.getByLabel('Email address').fill(logins[index].email);
        await page.getByLabel('Password', { exact: true }).fill(logins[index].password);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page).toHaveURL(base.origin + prefix + '/');
        await page.goto(assessmentPath + '&user_id=' + users[0]);
      }));
      await expect(pages[0].getByText('20/50', { exact: true })).toBeVisible();
      await expect(pages[0].getByText('40/50', { exact: true })).toBeVisible();
      await expect(pages[1].getByText('10/50', { exact: true })).toBeVisible();
      await expect(pages[1].getByText('40/50', { exact: true })).toHaveCount(0);
      await expect(pages[1].getByText('20/50', { exact: true })).toHaveCount(0);
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
  } finally {
    await Promise.all(users.map(id => service.auth.admin.deleteUser(id)));
    if (fixtureCreated) await service.from('engine_workbooks').delete().eq('slug', slug);
  }
});
