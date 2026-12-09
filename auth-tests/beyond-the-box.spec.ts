import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { beyondTheBoxDraft } from '../lib/workbooks/course-draft';
import { beyondTheBoxCommerce } from '../lib/workbooks/commerce';
import { certificatePdfPath } from '../lib/workbooks/course-certificate';
import { growthPlanHref, growthPlanKey, growthPlanPdfPath } from '../lib/workbooks/growth-plan';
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

test('private growth plans and certificates enforce ownership and the 21-lesson requirement', async ({ browser }, testInfo) => {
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
  const final = drafts.at(-1)!;
  const prefix = new URL(process.env.STUDIO_AUTH_TEST_URL ?? 'http://localhost:3000').pathname.replace(/\/$/, '');
  const certificate = prefix + certificatePdfPath(book.slug);
  const plan = prefix + growthPlanPdfPath(book.slug, final.id);
  const existing = await service.from('engine_workbooks').select('slug').eq('slug', book.slug).maybeSingle();
  expect(existing.error).toBeNull();
  expect(existing.data, 'Use a local test database without an existing Beyond the Box course.').toBeNull();
  const accounts: string[] = [];
  const contexts = [await browser.newContext(), await browser.newContext()];
  let fixtureCreated = false;

  try {
    expect((await service.from('engine_workbooks').insert(book)).error).toBeNull();
    fixtureCreated = true;
    const lessons = drafts.map(item => ({ id: item.id, workbook_slug: book.slug, content: item.draft }));
    expect((await service.from('engine_module_drafts').insert(lessons)).error).toBeNull();
    expect((await service.from('engine_modules').insert(lessons.map(item => ({ ...item, revision: 1 })))).error).toBeNull();

    const customers = await Promise.all(contexts.map(async context => {
      const email = crypto.randomUUID() + '@example.test';
      const password = 'Synthetic-' + crypto.randomUUID();
      const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
      expect(created.error).toBeNull();
      accounts.push(created.data.user!.id);
      const client = createClient(url, key, options);
      expect((await client.auth.signInWithPassword({ email, password })).error).toBeNull();
      const page = await context.newPage();
      await page.goto(prefix + '/login');
      await page.getByLabel('Email address').fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page).toHaveURL(url => url.pathname === prefix + '/' && !url.search);
      return { client, page, email, password, id: created.data.user!.id };
    }));
    const [owner, other] = customers;
    expect((await owner.client.from('profiles').update({ display_name: 'Sofía Rivera' }).eq('id', owner.id)).error).toBeNull();

    await owner.page.goto(prefix + growthPlanHref(book.slug, final.id));
    const goal = owner.page.getByRole('group', { name: 'Goal 1', exact: true });
    await expect(owner.page.getByText('Responses save as you work.', { exact: true })).toBeVisible();
    await expect(owner.page.getByRole('group', { name: /^Goal [123]$/ })).toHaveCount(3);
    await goal.getByLabel('What do you want to accomplish?').fill('Make time for creative work.');
    await goal.getByLabel('Which personal value does this goal support?').fill('Creativity');
    const weekly = goal.getByRole('group', { name: 'Weekly actions' });
    await weekly.getByRole('button', { name: 'Add row' }).click();
    await weekly.getByLabel('Week (1–13)').selectOption('1');
    await weekly.getByLabel('Action to take').fill('Sketch for ten minutes.');
    await expect(owner.page.getByRole('link', { name: 'Download saved plan PDF' })).toBeVisible();
    await owner.page.reload();
    await expect(weekly.getByLabel('Action to take')).toHaveValue('Sketch for ten minutes.');
    await weekly.getByLabel('Action to take').fill('Sketch for fifteen minutes.');
    await expect(owner.page.getByText('Responses saved.', { exact: true })).toBeVisible();

    const planResponse = await owner.page.request.get(plan);
    expect(planResponse.status()).toBe(200);
    expect(planResponse.headers()['cache-control']).toContain('no-store');
    expect(planResponse.headers()['content-disposition']).toContain('attachment');
    await testInfo.attach('synthetic-growth-plan.pdf', { body: await planResponse.body(), contentType: 'application/pdf' });
    expect((await other.page.request.get(plan + '&user_id=' + owner.id)).status()).toBe(404);
    const foreignPlan = await other.client.from('course_exercise_attempts').select('*').eq('user_id', owner.id).eq('exercise_key', growthPlanKey);
    expect(foreignPlan.data).toEqual([]);

    async function complete(lesson: typeof final) {
      const answers: Record<string, unknown> = {};
      for (const block of lesson.draft.blocks) {
        if (block.kind === 'reflection') answers[block.id] = 'Synthetic QA answer ' + block.id;
        if (block.kind === 'goal') answers[block.id] = { goal: 'Practice', step: 'Set a reminder', date: '' };
      }
      const result = await owner.client.rpc('save_course_lesson', {
        book_slug: book.slug, lesson: lesson.id, content_revision: 1, expected: 0,
        response: answers, complete: true, valid_complete: true,
      });
      expect(result.error).toBeNull();
      expect(result.data?.completed).toBe(true);
    }
    for (const lesson of drafts.slice(0, -1)) await complete(lesson);
    expect((await owner.page.request.get(certificate)).status()).toBe(404);
    await complete(final);
    const reader = prefix + '/workbooks/' + book.slug + '?module=' + final.id;
    await owner.page.goto(reader);
    await expect.poll(async () => {
      const result = await owner.client.rpc('my_course_progress');
      return result.data?.find((entry: { slug: string }) => entry.slug === book.slug)?.last_lesson_id;
    }).toBe(final.id);
    await owner.page.goto(prefix + '/account');
    await owner.page.getByRole('button', { name: 'Sign out' }).click();
    await expect(owner.page).toHaveURL(prefix + '/login');
    await owner.page.getByLabel('Email address').fill(owner.email);
    await owner.page.getByLabel('Password', { exact: true }).fill(owner.password);
    await owner.page.getByRole('button', { name: 'Sign in' }).click();
    await expect(owner.page).toHaveURL(url => url.pathname === prefix + '/' && !url.search);
    await owner.page.goto(prefix + '/my-workbooks');
    await expect(owner.page.getByText('Course complete · 21 of 21 lessons complete')).toBeVisible();
    await owner.page.getByRole('link', { name: 'Revisit course: Beyond the Box' }).click();
    await expect(owner.page).toHaveURL(reader);
    for (const block of final.draft.blocks) {
      if (block.kind === 'reflection') {
        await expect(owner.page.getByRole('textbox', { name: block.prompt })).toHaveValue('Synthetic QA answer ' + block.id);
      }
    }
    const saved = await owner.client.from('engine_progress').select('module_id,answers,completed').eq('user_id', owner.id);
    expect(saved.error).toBeNull();
    expect(saved.data).toHaveLength(21);
    for (const lesson of drafts) {
      const row = saved.data?.find(item => item.module_id === lesson.id);
      expect(row?.completed).toBe(true);
      for (const block of lesson.draft.blocks) {
        if (block.kind === 'reflection') expect(row?.answers[block.id]).toBe('Synthetic QA answer ' + block.id);
      }
    }
    await owner.page.goto(prefix + '/workbooks/' + book.slug + '?completion=1');
    await expect(owner.page.getByRole('link', { name: 'Download your certificate PDF' })).toBeVisible();
    const result = await owner.page.request.get(certificate);
    expect(result.status()).toBe(200);
    expect(result.headers()['cache-control']).toContain('no-store');
    expect(result.headers()['content-disposition']).toContain('attachment');
    await testInfo.attach('synthetic-certificate.pdf', { body: await result.body(), contentType: 'application/pdf' });
    const repeat = await owner.page.request.get(certificate);
    await testInfo.attach('synthetic-certificate-repeat.pdf', { body: await repeat.body(), contentType: 'application/pdf' });
    expect((await other.page.request.get(certificate + '?user_id=' + owner.id)).status()).toBe(404);
    const anonymous = await browser.newContext();
    try {
      expect((await anonymous.request.get(certificate, { maxRedirects: 0 })).headers()['content-type'] ?? '').not.toContain('application/pdf');
      expect((await anonymous.request.get(plan, { maxRedirects: 0 })).headers()['content-type'] ?? '').not.toContain('application/pdf');
    } finally {
      await anonymous.close();
    }
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await Promise.all(accounts.map(id => service.auth.admin.deleteUser(id)));
    if (fixtureCreated) await service.from('engine_workbooks').delete().eq('slug', book.slug);
  }
});

test('public and free course access survives payment, refund and a new purchase', async ({ browser }) => {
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
  const slug = book.slug;
  const [dayOne, dayTwo] = drafts;
  const prefix = new URL(process.env.STUDIO_AUTH_TEST_URL ?? 'http://localhost:3000').pathname.replace(/\/$/, '');
  const path = prefix + '/workbooks/' + slug;
  const existing = await service.from('engine_workbooks').select('slug').eq('slug', slug).maybeSingle();
  expect(existing.error).toBeNull();
  expect(existing.data).toBeNull();
  const ids: string[] = [];
  let seeded = false;
  const visitor = await browser.newContext();
  const adminView = await browser.newContext();
  try {
    expect((await service.from('engine_workbooks').insert(book)).error).toBeNull();
    seeded = true;
    const lessons = drafts.map(item => ({ id: item.id, workbook_slug: slug, content: item.draft }));
    expect((await service.from('engine_module_drafts').insert(lessons)).error).toBeNull();
    expect((await service.from('course_commerce').insert({
      slug, ...beyondTheBoxCommerce, regular_price: 'price_synthetic_regular', promo_price: 'price_synthetic_intro',
      promo_start: '2020-01-01T00:00:00Z', promo_end: '2099-01-01T00:00:00Z',
    })).error).toBeNull();

    async function customer() {
      const email = crypto.randomUUID() + '@example.test';
      const password = 'Synthetic-' + crypto.randomUUID();
      const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true });
      expect(error).toBeNull();
      ids.push(data.user!.id);
      const api = createClient(url!, key!, options);
      expect((await api.auth.signInWithPassword({ email, password })).error).toBeNull();
      return { id: data.user!.id, api, email, password };
    }
    const buyer = await customer();
    const admin = await customer();
    expect((await service.from('workbook_editor_accounts').insert({ user_id: admin.id })).error).toBeNull();

    const publicApi = createClient(url, key, options);
    expect((await publicApi.rpc('course_public_offer', { book_slug: slug })).data).toBeNull();
    expect((await service.from('engine_modules').insert(lessons.map(item => ({ ...item, revision: 1 })))).error).toBeNull();
    const publicOffer = await publicApi.rpc('course_public_offer', { book_slug: slug });
    expect(publicOffer.error).toBeNull();
    expect(publicOffer.data).toMatchObject({ amount: 999, regularAmount: 1999, fullAccess: false });
    expect(publicOffer.data.lessons).toHaveLength(21);
    expect(JSON.stringify(publicOffer.data)).not.toContain(dayTwo.draft.blocks.find(b => b.kind === 'lesson')?.body);
    const page = await visitor.newPage();
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Beyond the Box', exact: true })).toBeVisible();
    await expect(page.getByText('$9.99', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Start Your Free Lesson' }).click();
    await page.getByLabel('Email address').fill(buyer.email);
    await page.getByLabel('Password', { exact: true }).fill(buyer.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Identity Reflection Assessment (Initial)' })).toBeVisible();
    for (const rating of await page.getByRole('combobox').all()) await rating.selectOption('3');
    await page.getByRole('button', { name: 'Submit assessment' }).click();
    await expect(page.getByText('30/50', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Continue to Day 1' }).click();
    await expect(page.getByRole('heading', { name: 'What Is Your Box?' })).toBeVisible();
    await page.getByRole('link', { name: 'Open Identity Mapping', exact: true }).click();
    await expect(page.getByText('Responses save as you work.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Add row', exact: true }).click();
    await page.getByLabel('Role or label').fill('Learner');
    await expect(page.getByText('Responses saved.', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Return to lesson' }).click();
    await expect(page.getByText('Responses autosave as you work.', { exact: true })).toBeVisible();
    const marker = 'Private preview reflection';
    for (const block of dayOne.draft.blocks) {
      if (block.kind === 'reflection') await page.getByRole('textbox', { name: block.prompt }).fill(marker);
    }
    await page.getByRole('textbox', { name: 'My goal', exact: true }).fill('Practice consistently.');
    await page.getByRole('textbox', { name: 'My first step' }).fill('Set aside five minutes.');
    await page.getByRole('button', { name: 'Complete and continue' }).click();
    await expect(page.getByRole('heading', { name: "You've Taken the First Step Beyond the Box." })).toBeVisible();
    await expect(page.getByText('1 of 21 lessons complete')).toBeVisible();
    await page.goto(path + '?module=' + dayTwo.id);
    await expect(page.getByRole('link', { name: 'Return to My Dashboard' })).toBeVisible();

    const unreadable = await buyer.api.from('engine_modules').select('id,content').eq('workbook_slug', slug);
    expect(unreadable.error).toBeNull();
    expect(unreadable.data?.map(item => item.id)).toEqual([dayOne.id]);
    const denied = await buyer.api.rpc('save_course_lesson', {
      book_slug: slug, lesson: dayTwo.id, content_revision: 1, expected: 0, response: {}, complete: false, valid_complete: false,
    });
    expect(denied.data?.status).toBe('unavailable');
    const paidExercise = await buyer.api.rpc('save_course_exercise', {
      book_slug: slug, lesson: dayTwo.id, instance: 'growth:life-timeline', content_revision: 1, expected: 0, response: {},
    });
    expect(paidExercise.data?.status).toBe('unavailable');
    expect((await buyer.api.rpc('course_conversion_report', { book_slug: slug })).error?.code).toBe('42501');

    await page.goto(path + '?upgrade=1');
    const unlock = page.getByRole('button', { name: beyondTheBoxCommerce.purchase_button, exact: true });
    await expect(unlock).toBeVisible();
    if (process.env.STUDIO_AUTH_TEST_CHECKOUT_UNCONFIGURED === '1') {
      await unlock.click();
      await expect(page.getByText('Checkout is unavailable.', { exact: true })).toBeVisible();
      expect((await buyer.api.rpc('course_public_offer', { book_slug: slug })).data.fullAccess).toBe(false);
    }

    const pending = await service.rpc('reserve_workbook_checkout', { book_slug: slug, owner_id: buyer.id });
    expect(pending.error).toBeNull();
    expect(pending.data).toMatchObject({ amount: 999, stripe_price_id: 'price_synthetic_intro' });
    const notification = { event_id: 'evt_paid_' + pending.data.id, purchase_id: pending.data.id, session_id: 'cs_test_' + pending.data.id,
      payment_id: 'pi_' + pending.data.id, payment_state: 'paid', received_amount: 999, payment_currency: 'usd', refund_total: 0 };
    expect((await service.rpc('record_workbook_payment', notification)).data).toBe('recorded');
    expect((await service.rpc('record_workbook_payment', notification)).data).toBe('duplicate');
    expect((await service.rpc('reserve_workbook_checkout', { book_slug: slug, owner_id: buyer.id })).data).toBeNull();
    await page.goto(path + '?checkout=complete&learn=1');
    await expect(page.getByRole('heading', { name: dayTwo.draft.title })).toBeVisible();
    await expect(page.getByText('Purchase confirmed. Your full workbook is unlocked.')).toBeVisible();
    const unlocked = await buyer.api.from('engine_modules').select('id').eq('workbook_slug', slug);
    expect(unlocked.error).toBeNull();
    expect(unlocked.data?.map(item => item.id).sort()).toEqual(drafts.map(item => item.id).sort());
    await page.goto(path + '?module=' + dayOne.id);
    await expect(page.getByRole('textbox', { name: /List three labels/ })).toHaveValue(marker);

    expect((await service.rpc('record_workbook_payment', {
      ...notification, event_id: 'evt_refund_' + pending.data.id, payment_state: 'refund', refund_total: 999,
    })).data).toBe('recorded');
    await page.goto(path + '?module=' + dayTwo.id);
    await expect(page.getByRole('link', { name: 'Return to My Dashboard' })).toBeVisible();
    await page.goto(path + '?module=' + dayOne.id);
    await expect(page.getByRole('textbox', { name: /List three labels/ })).toHaveValue(marker);

    const analytics = await admin.api.rpc('course_conversion_report', { book_slug: slug });
    expect(analytics.error).toBeNull();
    expect(analytics.data).toMatchObject({ registrations: 1, freeCompletions: 1, assessments: 1, purchases: 1, paidCustomers: 0, revenue: 0 });
    expect(JSON.stringify(analytics.data)).not.toContain(marker);

    const adminPage = await adminView.newPage();
    await adminPage.goto(prefix + '/login');
    await adminPage.getByLabel('Email address').fill(admin.email);
    await adminPage.getByLabel('Password', { exact: true }).fill(admin.password);
    await adminPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(adminPage).toHaveURL(url => url.pathname === prefix + '/' && !url.search);
    await adminPage.goto(prefix + '/content-editor?workbook=' + slug);
    await expect(adminPage.getByRole('heading', { name: 'Pricing, access and conversion' })).toBeVisible();
    await adminPage.getByLabel('Promotion end (UTC)').fill('2021-01-01T00:00');
    await adminPage.getByRole('button', { name: 'Save pricing and access' }).click();
    await expect(adminPage.getByText('Course pricing and access settings saved.')).toBeVisible();
    const regular = await service.rpc('reserve_workbook_checkout', { book_slug: slug, owner_id: buyer.id });
    expect(regular.data).toMatchObject({ amount: 1999, stripe_price_id: 'price_synthetic_regular' });
    const retry = { event_id: 'evt_failed_' + regular.data.id, purchase_id: regular.data.id, session_id: 'cs_test_' + regular.data.id,
      payment_id: null, payment_state: 'failed', received_amount: null, payment_currency: null, refund_total: null };
    expect((await service.rpc('record_workbook_payment', retry)).data).toBe('recorded');
    expect((await buyer.api.rpc('course_public_offer', { book_slug: slug })).data.fullAccess).toBe(false);
    const restored = await service.rpc('reserve_workbook_checkout', { book_slug: slug, owner_id: buyer.id });
    expect(restored.data.id).not.toBe(regular.data.id);
    expect((await service.rpc('record_workbook_payment', {
      ...notification, event_id: 'evt_restored_' + restored.data.id, purchase_id: restored.data.id,
      session_id: 'cs_test_' + restored.data.id, payment_id: 'pi_' + restored.data.id, received_amount: 1999,
    })).data).toBe('recorded');
    expect((await buyer.api.rpc('course_public_offer', { book_slug: slug })).data.fullAccess).toBe(true);
    await page.goto(prefix + identityReflectionHref(dayOne.id, 'initial'));
    await expect(page.getByText('30/50', { exact: true })).toBeVisible();
  } finally {
    await visitor.close();
    await adminView.close();
    await Promise.all(ids.map(id => service.auth.admin.deleteUser(id)));
    if (seeded) await service.from('engine_workbooks').delete().eq('slug', slug);
  }
});
