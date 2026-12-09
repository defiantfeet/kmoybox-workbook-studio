import { expect, test } from '@playwright/test';

const editor = '/content-editor?workbook=beyond-the-box';
const customer = '/workbooks/beyond-the-box';
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+WAh0AAAAASUVORK5CYII=', 'base64');

test('edits course settings, uploads a cover and previews a formatted lesson on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(editor);
  await page.getByText('Course details and cover', { exact: true }).click();
  await page.getByLabel('Course title').fill('Beyond the Box Revised');
  await page.getByLabel('Category', { exact: true }).fill('Identity');
  await page.getByLabel('Cover image').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: pixel });
  await page.getByRole('button', { name: 'Save course details' }).click();
  await expect(page.getByRole('heading', { name: 'Beyond the Box Revised' })).toBeVisible();
  await page.getByRole('link', { name: 'The Labels We Carry', exact: true }).click();
  const writer = page.getByRole('textbox', { name: 'Educational content' });
  await writer.fill('A formatted opening for the lesson.');
  await writer.press('Control+a');
  await page.getByRole('button', { name: 'Bold', exact: true }).click();
  await expect(writer.locator('b, strong')).toHaveText('A formatted opening for the lesson.');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Draft saved.', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Preview as a customer' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Beyond the Box Revised' })).toBeVisible();
  await expect(page.getByText('Identity', { exact: true })).toBeVisible();
  await expect(page.locator('strong').filter({ hasText: 'A formatted opening for the lesson.' })).toBeVisible();
  const cover = page.locator('img.course-cover');
  await expect(cover).toBeVisible();
  const src = await cover.getAttribute('src');
  expect(src).toBeTruthy();
  const response = await page.request.get(src!);
  expect(response.headers()['content-type']).toBe('image/png');
  expect(await response.body()).toEqual(pixel);
  await expect(page.getByRole('button', { name: 'Complete lesson' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect((await page.request.get(customer)).status()).toBe(404);
});

test('reorders modules and lessons, duplicates a draft, schedules and controls visibility', async ({ page }) => {
  await page.goto(editor);
  const module = page.getByRole('region', { name: 'Recognizing the Box' });
  await module.getByRole('button', { name: 'Move lesson Where the Rules Began up' }).click();
  await expect(module.getByRole('link').first()).toHaveText('Where the Rules Began');
  await module.getByText('Edit module', { exact: true }).click();
  await module.getByLabel('Module name').fill('Recognizing Labels');
  await module.getByRole('button', { name: 'Save module' }).click();
  const renamed = page.getByRole('region', { name: 'Recognizing Labels' });
  await expect(renamed).toBeVisible();
  await renamed.getByRole('button', { name: 'Move module Recognizing Labels down' }).click();
  const groups = page.getByRole('region', { name: /^(Recognizing Labels|Separating Yourself From the Story)$/ });
  await expect(groups.first()).toHaveAccessibleName('Separating Yourself From the Story');

  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('link', { name: 'Open published course' })).toBeVisible();
  await page.getByLabel('Publication date and time (UTC)').fill(new Date(Date.now() + 86400000).toISOString().slice(0, 16));
  await page.getByRole('button', { name: 'Schedule publication' }).click();
  await expect(page.getByRole('button', { name: 'Cancel scheduled publication' })).toBeVisible();
  expect((await page.request.get(customer)).ok()).toBe(true);
  await page.getByRole('button', { name: 'Cancel scheduled publication' }).click();
  await expect(page.getByRole('button', { name: 'Cancel scheduled publication' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Unpublish course' }).click();
  await expect(page.getByRole('link', { name: 'Open published course' })).toHaveCount(0);
  expect((await page.request.get(customer)).status()).toBe(404);
  await page.getByRole('button', { name: 'Archive course' }).click();
  await expect(page.getByRole('button', { name: 'Restore as unpublished' })).toBeVisible();

  await page.getByText('Duplicate course', { exact: true }).click();
  await page.getByLabel('Copy URL name').fill('beyond-the-box-copy');
  await page.getByRole('button', { name: 'Duplicate as draft' }).click();
  await expect(page).toHaveURL(/workbook=beyond-the-box-copy/);
  await expect(page.getByText('Draft · 7 modules · 21 lessons')).toBeVisible();
  await expect(page.getByText('0 enrolled · 0 completed')).toBeVisible();
  await page.getByText('Add module', { exact: true }).click();
  await page.getByLabel('New module name').fill('Looking Ahead');
  await page.getByRole('button', { name: 'Create module' }).click();
  await expect(page.getByRole('link', { name: 'New lesson in Looking Ahead' })).toBeVisible();
  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Give every module at least one complete lesson' })).toBeVisible();
});
