import { expect, test, type Page } from '@playwright/test';
import { beyondTheBoxIdentityReflection as curriculum } from '../content/beyond-the-box';
import { beyondTheBoxDraft } from '../lib/workbooks/course-draft';
import { identityReflectionHref } from '../lib/workbooks/identity-reflection';

const { drafts } = beyondTheBoxDraft();
const dayOne = drafts[0].id;
const dayTwentyOne = drafts.at(-1)!.id;
const course = '/workbooks/beyond-the-box';
const initial = identityReflectionHref(dayOne, 'initial');
const final = identityReflectionHref(dayTwentyOne, 'final');

async function respond(page: Page, ratings: number[]) {
  for (const [index, value] of ratings.entries()) await page.getByLabel(curriculum.statements[index]).selectOption(String(value));
  await page.getByRole('button', { name: 'Submit assessment' }).click();
}

test('compares distinct private attempts, preserves the baseline and supports skipping', async ({ page }) => {
  await page.goto('/content-editor?workbook=beyond-the-box');
  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('link', { name: 'Open published course' })).toBeVisible();
  await page.goto(course + '?overview=1');
  await page.getByRole('button', { name: 'Enroll in course' }).click();
  await expect(page).toHaveURL(initial);
  const submit = page.getByRole('button', { name: 'Submit assessment' });
  await expect(page.getByRole('combobox')).toHaveCount(10);
  for (const select of await page.getByRole('combobox').all()) await expect(select).toHaveValue('');
  await expect(submit).toBeDisabled();
  await page.getByRole('link', { name: 'Skip for now' }).click();
  await expect(page).toHaveURL(course + '?module=' + dayOne);
  await page.getByRole('link', { name: 'Open optional initial assessment' }).click();
  await respond(page, [1, 2, 3, 2, 3, 4, 3, 2, 3, 3]);
  await expect(page.getByText('26/50', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Take another initial reflection' }).click();
  await expect(page.getByLabel(curriculum.statements[0])).toHaveValue('');
  await respond(page, Array(10).fill(5));
  await expect(page).toHaveURL(initial);
  await expect(page.getByText('26/50', { exact: true })).toBeVisible();
  await page.goto(final);
  await expect(page.getByText('This optional reflection is available after Day 21.')).toBeVisible();
  await page.getByRole('link', { name: 'Return to Day 21' }).click();
  for (const block of drafts.at(-1)!.draft.blocks) {
    if (block.kind === 'reflection') await page.getByRole('textbox', { name: block.prompt }).fill('A small practice I can return to.');
  }
  await page.getByRole('textbox', { name: 'My goal', exact: true }).fill('Practice consistently.');
  await page.getByRole('textbox', { name: 'My first step' }).fill('Set aside five minutes.');
  await page.getByRole('button', { name: 'Complete and continue' }).click();
  await expect(page).toHaveURL(final);
  await page.getByRole('link', { name: 'Skip for now' }).click();
  await expect(page).toHaveURL(course + '?completion=1');
  await expect(page.getByText('1 of 21 lessons complete')).toBeVisible();
  await page.getByRole('link', { name: 'Open optional final assessment' }).click();
  await respond(page, [4, 4, 4, 4, 4, 5, 4, 4, 4, 5]);
  await expect(page.getByText('42/50', { exact: true })).toBeVisible();
  await expect(page.getByText('+16', { exact: true })).toBeVisible();
  await expect(page.getByText('4.25/5', { exact: true })).toBeVisible();
  await expect(page.getByText('2.33/5', { exact: true })).toBeVisible();
  await expect(page.getByText('4.33/5', { exact: true })).toBeVisible();
  await page.getByText('Compare individual responses', { exact: true }).click();
  await expect(page.getByText('Initial: 1 · Strongly disagree · Final: 4 · Agree · Change: +3')).toBeVisible();
  await page.getByLabel(curriculum.prompts[0]).fill('I can state my preferences more clearly today.');
  await expect(page.getByText('Responses saved.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(curriculum.prompts[0])).toHaveValue('I can state my preferences more clearly today.');
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const data = await (await page.request.get('/personal-data?scope=workbooks')).json();
  expect(data.courseAssessments).toHaveLength(3);
});
