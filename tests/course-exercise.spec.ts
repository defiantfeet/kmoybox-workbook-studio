import { expect, test, type Page } from '@playwright/test';

const editor = '/content-editor?workbook=beyond-the-box';
const customer = '/workbooks/beyond-the-box';
const lesson = 'b7b00100-62d9-46ba-a8fd-000000000000';
const reader = customer + '?module=' + lesson;
const instance = '50000000-0000-4000-8000-000000000001';

async function publish(page: Page) {
  await page.goto(editor);
  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('link', { name: 'Open published course' })).toBeVisible();
  await page.goto(reader);
}

test('runs the existing identity map control in a private lesson attempt and returns to the lesson', async ({ page }) => {
  await publish(page);
  await page.getByRole('link', { name: 'Open Identity Mapping', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Identity Mapping', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add row' }).click();
  await page.getByLabel('Role or label').fill('Learner');
  await page.getByLabel('What fits today').fill('I enjoy trying new things.');
  await expect(page.getByRole('button', { name: 'Map node 1: Learner' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Responses saved.');
  await page.getByRole('link', { name: 'Return to lesson' }).click();
  await expect(page).toHaveURL(reader);
  await page.goto('/becoming/identity-mapping');
  await expect(page.getByRole('button', { name: 'Map node 1: Learner' })).toHaveCount(0);
  await page.goto(reader);
  await page.getByRole('link', { name: 'Open Identity Mapping', exact: true }).click();
  await expect(page.getByLabel('Role or label')).toHaveValue('Learner');

  const exportResponse = await page.request.get('/personal-data');
  const data = await exportResponse.json();
  expect(data.courseExerciseAttempts).toHaveLength(1);
  expect(data.courseExerciseAttempts[0]).toMatchObject({ course_slug: 'beyond-the-box', lesson_id: lesson, exercise_key: 'growth:identity-mapping' });
  expect(data.journalEntries.some((entry: { body: string }) => entry.body.includes('I enjoy trying new things.'))).toBe(false);
});

test('renders all author-defined field types and recovers an interrupted autosave without overwriting a newer version', async ({ page, context }) => {
  await page.goto(editor + '&module=' + lesson);
  const options = [{ id: 'care', label: 'Care' }, { id: 'learning', label: 'Learning' }, { id: 'rest', label: 'Rest' }];
  const definitions = [{ id: instance, title: 'Practice and reflection', assessment: true, fields: [
    { id: 'name', label: 'Write a short note', kind: 'short' },
    { id: 'journal', label: 'Private journal response', kind: 'journal' },
    { id: 'selections', label: 'Pick themes', kind: 'multiple', options, limit: 3 },
    { id: 'energy', label: 'Energy', kind: 'rating', min: 1, max: 10 },
    { id: 'events', label: 'List events', kind: 'table', columns: ['Event', 'What happened'] },
    { id: 'values', label: 'Rank values', kind: 'ranking', options, limit: 3 },
    { id: 'plan', label: 'Action plan', kind: 'plan' },
  ] }];
  await page.getByText('Custom exercises', { exact: true }).click();
  await page.getByLabel('Import exercise definitions (JSON)').setInputFiles({
    name: 'exercises.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(definitions)),
  });
  await expect(page.getByText('Practice and reflection', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Draft saved.', { exact: true })).toBeVisible();
  await publish(page);
  await page.getByRole('link', { name: 'Open Practice and reflection' }).click();
  await expect(page).toHaveURL(/activity=custom%3A/);
  const url = page.url();
  await page.getByLabel('Write a short note').fill('An initial note');
  await page.getByLabel('Private journal response').fill('Earlier private writing.');
  await page.getByRole('group', { name: 'Pick themes' }).getByRole('checkbox', { name: 'Care' }).check();
  await page.getByRole('combobox', { name: 'Energy', exact: true }).selectOption('8');
  await page.getByRole('button', { name: 'Add row', exact: true }).click();
  await page.getByLabel('Event', { exact: true }).fill('A meaningful conversation');
  const ranks = page.getByRole('group', { name: 'Rank values' });
  await ranks.getByRole('checkbox', { name: 'Care', exact: true }).check();
  await ranks.getByRole('checkbox', { name: /^Learning/ }).check();
  await ranks.getByRole('button', { name: 'Move Learning up' }).click();
  await page.getByLabel('My first step').fill('Put it on my calendar');
  await expect(page.getByRole('status')).toHaveText('Responses saved.');

  const outage = (route: Parameters<Parameters<typeof page.route>[1]>[0]) =>
    route.request().headers()['next-action'] ? route.abort() : route.continue();
  await page.route('**/workbooks/**', outage);
  await page.getByLabel('Private journal response').fill('Recovered writing from this tab.');
  await expect(page.getByRole('alert').filter({ hasText: 'Could not save' })).toBeVisible();
  const storage = await page.evaluate(() => Object.entries(sessionStorage).filter(([key]) => key.startsWith('kmoybox-course-recovery:')));
  expect(storage).toHaveLength(1);
  expect(JSON.stringify(storage)).not.toContain('Recovered writing');
  await page.unroute('**/workbooks/**', outage);
  await page.reload();
  await expect(page.getByLabel('Private journal response')).toHaveValue('Recovered writing from this tab.');
  await expect(page.getByRole('combobox', { name: 'Energy', exact: true })).toHaveValue('8');
  await expect(ranks.locator('.values-ranked li').first()).toContainText('Learning');
  await expect(page.getByRole('status')).toHaveText('Responses saved.');

  const stale = await context.newPage();
  await stale.goto(url);
  await expect(stale.getByLabel('Private journal response')).toHaveValue('Recovered writing from this tab.');
  await page.getByLabel('Private journal response').fill('Newer saved writing.');
  await expect(page.getByRole('status')).toHaveText('Responses saved.');
  await stale.getByLabel('Private journal response').fill('Work from the other tab.');
  await expect(stale.getByRole('alert').filter({ hasText: 'There is a newer saved version' })).toBeVisible();
  await expect(stale.getByRole('button', { name: 'Download unsaved copy' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Private journal response')).toHaveValue('Newer saved writing.');
  const submit = page.getByRole('button', { name: 'Submit assessment' });
  await submit.click();
  await expect(page.getByText('1 attempt submitted')).toBeVisible();
  await submit.click();
  await expect(page.getByText('2 attempts submitted')).toBeVisible();
  await page.reload();
  await expect(page.getByText('2 attempts submitted')).toBeVisible();
});
