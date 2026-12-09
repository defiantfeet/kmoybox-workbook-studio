import { createClient } from '@supabase/supabase-js';
import { expect, test, type Page } from '@playwright/test';

const authOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const pathPrefix = new URL(process.env.STUDIO_AUTH_TEST_URL ?? 'http://localhost:3000').pathname.replace(/\/$/, '');

async function signIn(page: Page, email: string, password: string) {
  await page.goto(pathPrefix + '/login');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(url => (url.pathname === pathPrefix || url.pathname === pathPrefix + '/') && !url.search);
}

test('two customer accounts cannot read, update or delete each other’s course records', async ({ browser }) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  test.skip(!url || !key || !secret, 'Local Supabase test credentials are required.');
  if (!url || !key || !secret || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Use an isolated loopback database for the customer isolation test.');
  }

  const service = createClient(url, secret, authOptions);
  const fixtureId = crypto.randomUUID().slice(0, 8);
  const slug = 'privacy-' + fixtureId;
  const password = 'Synthetic-' + crypto.randomUUID();
  const emails = ['customer-a-' + fixtureId + '@example.test', 'customer-b-' + fixtureId + '@example.test'];
  const customers = await Promise.all(emails.map(async email => {
    const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (!created.data.user || created.error) throw new Error('Could not create the local test account.');
    const api = createClient(url, key, authOptions);
    const signInResult = await api.auth.signInWithPassword({ email, password });
    if (signInResult.error || !signInResult.data.session) throw new Error('Could not sign in the local API client.');
    return { id: created.data.user.id, api };
  }));
  const [alice, bob] = customers;
  const required = crypto.randomUUID();
  const optional = crypto.randomUUID();
  const prompt = crypto.randomUUID();
  const assessmentId = crypto.randomUUID();
  const assessmentKey = 'custom:' + assessmentId;
  const book = await service.from('engine_workbooks').insert({
    slug, title: 'Course Privacy Fixture', summary: 'Synthetic fixture.',
    course: { subtitle: 'Privacy checks', collection: 'Foundations', volume: '001', durationDays: 2, difficulty: 'Beginner' },
  });
  expect(book.error).toBeNull();
  const drafts = [required, optional].map((id, index) => ({
    id, workbook_slug: slug, content: {
      format: 1, title: index ? 'Optional lesson' : 'Required lesson', chapter: 'First steps', chapterOrder: 1, order: index + 1,
      courseLesson: { required: !index, objective: 'Reflect privately', durationMinutes: 10, growthTool: 'identity-mapping',
        affirmation: 'I can reflect.', activities: [{ id: assessmentId, title: 'Practice assessment', assessment: true,
          fields: [{ id: 'reflection', label: 'Assessment response', kind: 'journal' }] }] },
      blocks: [{ id: prompt, kind: 'reflection', prompt: 'Your private reflection' }],
    },
  }));
  expect((await service.from('engine_module_drafts').insert(drafts)).error).toBeNull();
  expect((await service.from('engine_modules').insert(drafts.map(item => ({ ...item, revision: 1 })))).error).toBeNull();

  const frames = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const [pageA, pageB] = await Promise.all(frames.map(frame => frame.newPage()));
    await Promise.all([signIn(pageA, emails[0], password), signIn(pageB, emails[1], password)]);
    const course = pathPrefix + '/workbooks/' + slug;
    const marker = 'Alice private ' + fixtureId;
    const bobMarker = 'Bob private ' + fixtureId;
    function lessonArgs(id: string, text: string) {
      return { book_slug: slug, lesson: id, content_revision: 1, expected: 0,
        response: { [prompt]: text }, complete: true, valid_complete: true };
    }
    const submittedArgs = { book_slug: slug, lesson: required, instance: assessmentKey, expected: 0, content_revision: 1,
      response: { reflection: marker }, submission: crypto.randomUUID() };

    await pageA.goto(course + '?module=' + required);
    await pageA.getByLabel('Your private reflection').fill(marker);
    await expect(pageA.getByText('Responses saved.', { exact: true })).toBeVisible();
    await pageA.goto(course + '?module=' + optional);
    expect((await alice.api.rpc('save_course_lesson', lessonArgs(optional, 'Optional activity'))).data.completed).toBe(true);
    expect((await alice.api.rpc('my_course_progress')).data?.find((item: { slug: string }) => item.slug === slug))
      .toMatchObject({ lesson_count: 1, completed_count: 0, completed_at: null });
    await pageA.goto(course + '?module=' + required);
    await pageA.getByRole('button', { name: 'Complete lesson', exact: true }).click();
    await expect(pageA.getByText('Lesson complete', { exact: true })).toBeVisible();
    const firstSubmission = await alice.api.rpc('submit_course_exercise', submittedArgs);
    expect(firstSubmission.error).toBeNull();
    expect(firstSubmission.data).toMatchObject({ completed: true, assessmentCount: 1 });
    expect((await alice.api.rpc('submit_course_exercise', submittedArgs)).data.assessmentCount).toBe(1);

    const first = await pageA.request.get(pathPrefix + '/personal-data?scope=workbooks');
    expect(first.headers()['cache-control']).toContain('no-store');
    const own = await first.json();
    expect(own.courseAssessments[0].answers.reflection).toBe(marker);
    expect(own.courseLearning.find((item: { course_slug: string }) => item.course_slug === slug).completed_at).toBeTruthy();
    await pageB.goto(course + '?module=' + required + '&user_id=' + alice.id);
    await expect(pageB.getByLabel('Your private reflection')).toHaveValue('');
    await pageB.goto(course + '?module=' + required + '&activity=' + encodeURIComponent(assessmentKey) + '&owner=' + alice.id);
    await expect(pageB.getByLabel('Assessment response')).toHaveValue('');
    expect(await (await pageB.request.get(pathPrefix + '/personal-data?scope=workbooks&user_id=' + alice.id)).text()).not.toContain(marker);
    for (const table of ['engine_progress', 'course_learning', 'course_exercise_attempts', 'course_assessment_attempts']) {
      const query = await bob.api.from(table).select('*').eq('user_id', alice.id);
      expect(query.error, table).toBeNull();
      expect(query.data, table).toEqual([]);
    }
    const forged = await bob.api.rpc('submit_course_exercise', { ...submittedArgs, owner_id: alice.id });
    expect(forged.error).toBeTruthy();

    expect((await bob.api.rpc('save_course_lesson', lessonArgs(required, bobMarker))).data.completed).toBe(true);
    expect((await bob.api.rpc('submit_course_exercise', { ...submittedArgs, response: { reflection: bobMarker } })).data.assessmentCount).toBe(1);
    expect((await alice.api.from('journal_entries').insert({ user_id: alice.id, title: 'Separate journal', body: 'Journal stays.' })).error).toBeNull();
    await pageA.goto(pathPrefix + '/account');
    await pageA.getByText('Delete workbook responses', { exact: true }).click();
    await pageA.getByLabel('Type DELETE WORKBOOK RESPONSES to confirm').fill('DELETE WORKBOOK RESPONSES');
    await pageA.getByRole('button', { name: 'Permanently delete my workbook responses' }).click();
    await expect(pageA.getByText('Your workbook responses and assessment attempts were deleted.')).toBeVisible();
    const erased = await (await pageA.request.get(pathPrefix + '/personal-data')).json();
    expect(erased.courseAssessments).toEqual([]);
    expect(erased.moduleResponses).toEqual([]);
    expect(erased.journalEntries.map((item: { body: string }) => item.body)).toContain('Journal stays.');
    const retained = await (await pageB.request.get(pathPrefix + '/personal-data?scope=workbooks')).json();
    expect(retained.courseAssessments[0].answers.reflection).toBe(bobMarker);
    expect(retained.courseLearning.find((item: { course_slug: string }) => item.course_slug === slug).completed_at).toBeTruthy();
  } finally {
    await Promise.all(frames.map(frame => frame.close()));
  }
});
