import { expect, test } from '@playwright/test';

const dancer = '/workbooks/the-dancer-mindset';
const second = '10000000-0000-4000-8000-000000000002';
const reflection = 'What do you notice about how you’re arriving at practice today?';

test('saves a later module draft and resumes it with the saved response', async ({ page }) => {
  await page.goto('/workbooks');
  await page.getByRole('link', { name: 'Open The Dancer Mindset' }).click();
  await expect(page.getByText('Demonstration workbook', { exact: true })).toBeVisible();
  await page.getByRole('navigation', { name: 'Workbook chapters' }).getByRole('link', { name: /Make room for a second try/ }).click();
  await page.getByRole('textbox', { name: /Which part of a recent practice/ }).fill('I would mark the turn more slowly.');
  await page.getByRole('button', { name: 'Save responses' }).click();
  await expect(page.getByRole('status')).toHaveText('Responses saved.');
  await page.goto(dancer);
  await expect(page).toHaveURL(new RegExp('module=' + second));
  await expect(page.getByRole('textbox', { name: /Which part of a recent practice/ })).toHaveValue('I would mark the turn more slowly.');
  await expect(page.getByRole('progressbar', { name: 'Module completion' })).toHaveAttribute('aria-valuenow', '0');
});

test('validates completion, restores typed answers, and downloads a private PDF', async ({ page, browser }) => {
  await page.goto(dancer);
  await page.getByRole('textbox', { name: reflection }).fill('I’m curious, even though my timing feels rusty.');
  await page.getByRole('button', { name: 'Complete module' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Draft saved.' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: reflection })).toHaveValue('I’m curious, even though my timing feels rusty.');
  await page.getByRole('radio', { name: 'Exhale before the first count' }).check();
  await page.getByRole('radio', { name: '4', exact: true }).check();
  await page.getByRole('button', { name: 'Complete module' }).click();
  await expect(page.getByText('Module complete', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Module completion' })).toHaveAttribute('aria-valuenow', '33');
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Exhale before the first count' })).toBeChecked();
  await expect(page.getByRole('radio', { name: '4', exact: true })).toBeChecked();
  await page.getByRole('navigation', { name: 'Workbook chapters' }).getByRole('link', { name: /Plan one repeatable practice/ }).click();
  await page.getByRole('textbox', { name: 'My goal', exact: true }).fill('Practice a familiar phrase three times.');
  await page.getByRole('textbox', { name: 'My first step' }).fill('Put the track in a practice playlist.');
  await page.getByLabel('Target date (optional)').fill('2026-12-01');
  await page.getByRole('button', { name: 'Complete module' }).click();
  await expect(page.getByRole('progressbar', { name: 'Module completion' })).toHaveAttribute('aria-valuenow', '67');

  const pdf = await page.request.get('/workbook-pdf/the-dancer-mindset');
  expect(pdf.ok()).toBeTruthy();
  expect(pdf.headers()['cache-control']).toBe('private, no-store');
  const body = await pdf.body();
  expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  const download = page.waitForEvent('download', { timeout: 15_000 });
  await page.getByRole('link', { name: 'Download my responses (PDF)' }).click();
  expect((await download).suggestedFilename()).toBe('the-dancer-mindset-responses.pdf');
  const stranger = await browser.newContext();
  try {
    const empty = await stranger.request.get(new URL('/workbook-pdf/the-dancer-mindset', page.url()).href);
    expect(empty.ok()).toBeTruthy();
    expect((await empty.body()).byteLength).toBeLessThan(body.byteLength);
    const anotherPage = await stranger.newPage();
    await anotherPage.goto(new URL(dancer, page.url()).href);
    await expect(anotherPage.getByRole('textbox', { name: reflection })).toHaveValue('');
  } finally {
    await stranger.close();
  }
});

test('author creates, previews, edits and publishes a module without code', async ({ page }) => {
  await page.goto('/account');
  await page.getByRole('link', { name: 'Workbook content editor' }).click();
  await page.getByRole('textbox', { name: 'Workbook title' }).fill('Practicing Pause');
  await page.getByRole('textbox', { name: 'Workbook URL name' }).fill('practicing-pause');
  await page.getByRole('textbox', { name: 'Description' }).fill('A workbook created from the editor.');
  await page.getByRole('button', { name: 'Create workbook' }).click();
  await page.getByRole('link', { name: 'New module' }).click();
  await page.getByLabel('Import a module from JSON (optional)').setInputFiles({
    name: 'module.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      format: 1, title: 'Imported module', chapter: 'Begin here', chapterOrder: 1, order: 1,
      blocks: [{ id: crypto.randomUUID(), kind: 'lesson', body: 'Take one easy breath.' }],
    })),
  });
  await expect(page.getByRole('textbox', { name: 'Module title' })).toHaveValue('Imported module');
  await page.getByRole('textbox', { name: 'Module title' }).fill('Start with a pause');
  await page.getByLabel('Chapter title').fill('Begin here');
  await page.getByRole('textbox', { name: 'Lesson text' }).fill('Pause long enough to take one easy breath.');
  await page.getByLabel('Block type').selectOption('reflection');
  await page.getByRole('button', { name: 'Add block' }).click();
  await page.getByRole('textbox', { name: 'Question or prompt' }).fill('What did you notice?');
  await page.getByRole('button', { name: 'Preview module' }).click();
  await expect(page.getByRole('region', { name: 'Module preview' }).getByText('What did you notice?')).toBeVisible();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('status', { name: '' }).filter({ hasText: 'Draft saved.' })).toBeVisible();
  const draftUrl = page.url();
  await page.goto('/workbooks');
  await expect(page.getByRole('link', { name: 'Open Practicing Pause' })).toHaveCount(0);
  await page.goto(draftUrl);
  await page.getByRole('button', { name: 'Publish saved draft' }).click();
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open published workbook' }).click();
  await expect(page.getByRole('textbox', { name: 'What did you notice?' })).toBeVisible();

  await page.goto(draftUrl);
  await page.getByRole('textbox', { name: 'Question or prompt' }).fill('What changed after that breath?');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Unpublished changes', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Open published workbook' }).click();
  await expect(page.getByRole('textbox', { name: 'What did you notice?' })).toBeVisible();
  await page.goto(draftUrl);
  await page.getByRole('button', { name: 'Publish saved draft' }).click();
  await page.getByRole('link', { name: 'Open published workbook' }).click();
  await expect(page.getByRole('textbox', { name: 'What changed after that breath?' })).toBeVisible();
});

test('keeps course drafts private and tracks published lessons independently', async ({ page, browser }) => {
  const course = '/workbooks/beyond-the-box';
  const editor = '/content-editor?workbook=beyond-the-box';
  const firstLesson = 'The Labels We Carry';
  await page.goto('/workbooks');
  await expect(page.getByRole('link', { name: 'Open Beyond the Box' })).toHaveCount(0);
  expect((await page.request.get(course)).status()).toBe(404);
  expect((await page.request.get('/workbook-pdf/beyond-the-box')).status()).toBe(404);

  await page.goto(editor);
  await expect(page.getByText('Draft · 7 modules · 21 lessons')).toBeVisible();
  await page.getByRole('link', { name: firstLesson }).click();
  await page.getByRole('button', { name: 'Preview lesson' }).click();
  const preview = page.getByRole('region', { name: 'Lesson preview' });
  await expect(preview.getByRole('heading', { name: 'Affirm' })).toBeVisible();
  await expect(preview.getByRole('link', { name: 'Open Identity Mapping (new tab)' })).toHaveAttribute('href', '/becoming/identity-mapping');

  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Course published.' })).toBeVisible();
  await page.getByRole('link', { name: 'Open published course' }).click();
  const outline = page.getByRole('navigation', { name: 'Course modules' });
  await expect(outline.locator('summary')).toHaveCount(7);
  await expect(outline.locator('a')).toHaveCount(21);
  await expect(outline.getByRole('link')).toHaveCount(3);
  await expect(page.getByRole('heading', { name: firstLesson })).toBeVisible();

  const privateAnswer = 'I used to think I had to have every answer.';
  const guided = page.getByRole('textbox', { name: /List three labels/ });
  await guided.fill(privateAnswer);
  await page.getByRole('button', { name: 'Complete lesson' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Draft saved.' })).toBeVisible();
  await page.getByRole('textbox', { name: /Which label affects/ }).fill('The label left out how much I enjoy learning.');
  await page.getByRole('textbox', { name: 'My goal', exact: true }).fill('Ask one question at practice.');
  await page.getByRole('textbox', { name: 'My first step' }).fill('Write the question down.');
  await page.getByRole('button', { name: 'Complete lesson' }).click();
  await expect(page.getByText('1 of 21 lessons complete')).toBeVisible();

  await page.getByRole('link', { name: 'Next lesson' }).click();
  await page.getByRole('textbox', { name: /Pick a low-stakes rule/ }).fill('An answer saved in the second lesson.');
  await page.getByRole('button', { name: 'Save responses' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Responses saved.' })).toBeVisible();
  await page.goto(course);
  await expect(page.getByRole('heading', { name: 'Where the Rules Began' })).toBeVisible();

  await outline.getByRole('link', { name: new RegExp(firstLesson) }).click();
  await expect(guided).toHaveValue(privateAnswer);
  const other = await browser.newContext();
  try {
    const response = await other.request.get(new URL(course, page.url()).href);
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain(privateAnswer);
  } finally {
    await other.close();
  }
});

test('an editor can create another course and save its first lesson', async ({ page }) => {
  await page.goto('/content-editor');
  await page.getByText('Create a course', { exact: true }).click();
  const form = page.locator('details');
  await form.getByLabel('Course title').fill('Practicing Choice');
  await form.getByLabel('Course URL name').fill('practicing-choice');
  await form.getByLabel('Description').fill('A second course for the studio.');
  await form.getByLabel('Subtitle').fill('Making everyday decisions');
  await form.getByLabel('Collection').fill('KMOYBOX Foundations');
  await form.getByLabel('Volume').fill('002');
  await form.getByLabel('Duration in days').fill('5');
  await form.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('link', { name: 'New lesson' }).click();
  await page.getByLabel('Lesson title').fill('Make a choice');
  await page.getByLabel('Module title').fill('Choose a direction');
  await page.getByLabel('Learning objective').fill('Name one value that can guide a choice.');
  await page.getByLabel('Interactive growth tool').selectOption('values-assessment');
  await page.getByLabel('Affirmation').fill('I can choose a direction.');
  await page.getByRole('textbox', { name: 'Educational content' }).fill('A value can give a decision direction.');
  const prompts = page.getByLabel('Question or prompt');
  await prompts.nth(0).fill('Name a choice.');
  await prompts.nth(1).fill('Which value matters here?');
  await prompts.nth(2).fill('Plan one action aligned with your value.');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose a direction' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Make a choice' })).toBeVisible();
});
