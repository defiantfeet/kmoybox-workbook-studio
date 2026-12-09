import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const editor = '/content-editor?workbook=beyond-the-box';
const course = '/workbooks/beyond-the-box';
const first = 'b7b00100-62d9-46ba-a8fd-000000000000';
const second = 'b7b00100-62d9-46ba-a8fd-000000000010';
const third = 'b7b00100-62d9-46ba-a8fd-000000000020';

async function publishDemo(page: Page) {
  await page.goto(editor);
  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('link', { name: 'Open published course' })).toBeVisible();
}

test('enrolls, autosaves reflection, embeds a Growth tool and resumes a visit with no responses', async ({ page }) => {
  expect((await page.request.get(course)).status()).toBe(404);
  await publishDemo(page);
  await page.goto('/my-workbooks');
  await expect(page.getByText('Your courses will appear here after you enroll.')).toBeVisible();
  await page.getByRole('link', { name: 'Browse workbooks' }).click();
  await page.getByRole('link', { name: 'Open Beyond the Box' }).click();
  await expect(page.getByRole('heading', { name: 'Learning objectives' })).toBeVisible();
  await expect(page.locator('img.course-cover')).toBeVisible();
  const curriculum = page.getByRole('region', { name: 'Course curriculum' });
  await expect(curriculum.locator('summary')).toHaveCount(7);
  await curriculum.locator('summary').nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(curriculum.locator('details').nth(1)).toHaveAttribute('open', '');
  await page.getByRole('button', { name: 'Enroll in course' }).click();
  await page.getByRole('link', { name: 'Skip for now' }).click();
  await expect(page).toHaveURL(course + '?module=' + first);
  const reader = page.getByRole('region', { name: 'The Labels We Carry' });
  for (const title of ['Learn', 'Explore', 'Apply', 'Reflect', 'Act', 'Affirm']) {
    await expect(reader.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  const guided = reader.getByRole('textbox', { name: /List three labels/ });
  await guided.fill('Private writing in the lesson.');
  await expect(reader.getByRole('status').filter({ hasText: 'Responses saved.' })).toBeVisible();
  await page.reload();
  await expect(guided).toHaveValue('Private writing in the lesson.');

  await reader.getByText('Practice Identity Mapping here', { exact: true }).click();
  const embedded = reader.getByRole('region', { name: 'Course exercise responses' });
  await embedded.getByRole('button', { name: 'Add row' }).click();
  await embedded.getByLabel('Role or label').fill('A course-only role');
  await expect(embedded.getByRole('status')).toHaveText('Responses saved.');
  await reader.getByText('Practice Identity Mapping here', { exact: true }).click();
  await reader.getByRole('textbox', { name: /Which label affects/ }).fill('The parts of me that I am still learning.');
  await reader.getByRole('textbox', { name: 'My goal', exact: true }).fill('Practice a kinder label.');
  await reader.getByRole('textbox', { name: 'My first step' }).fill('Write it down.');
  await reader.getByRole('button', { name: 'Complete and continue' }).click();
  await expect(page).toHaveURL(course + '?module=' + second);
  await expect(page.getByText('1 of 21 lessons complete')).toBeVisible();

  await page.getByRole('link', { name: 'Next lesson' }).click();
  await expect(page).toHaveURL(course + '?module=' + third);
  await expect.poll(async () => {
    const request = await page.request.get('/personal-data');
    return (await request.json()).courseLearning.find((item: { course_slug: string }) => item.course_slug === 'beyond-the-box')?.last_lesson_id;
  }).toBe(third);
  await page.goto('/my-workbooks');
  await expect(page.getByRole('progressbar', { name: 'Beyond the Box completion' })).toHaveAttribute('aria-valuenow', '5');
  await page.getByRole('link', { name: 'Resume course: Beyond the Box' }).click();
  await expect(page).toHaveURL(course + '?module=' + third);
  await page.getByRole('link', { name: /The Labels We Carry Complete/ }).click();
  await expect(guided).toHaveValue('Private writing in the lesson.');
  await expect(page.getByText('Lesson complete', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'View course progress' }).click();
  await expect(page.getByRole('heading', { name: 'Course progress' })).toBeVisible();
  await expect(page.getByText('1 of 21 lessons complete')).toBeVisible();
});

test('customer pages fit small phones, tablets, and desktops with accessible contrast and navigation', async ({ page }) => {
  await publishDemo(page);
  for (const width of [360, 820, 1440]) {
    await page.setViewportSize({ width, height: 920 });
    await page.goto(course + '?overview=1');
    await expect(page.getByRole('heading', { name: 'Beyond the Box', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.goto(course + '?module=' + first);
    await expect(page.getByRole('heading', { name: 'The Labels We Carry', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  const accessibility = await new AxeBuilder({ page }).include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(accessibility.violations).toEqual([]);
});

test('completing the final lesson lands on the 100 percent completion dashboard and allows revisits', async ({ page }) => {
  await page.goto('/content-editor');
  await page.getByText('Create a course', { exact: true }).click();
  const author = page.locator('details');
  await author.getByLabel('Course title').fill('One Lesson Course');
  await author.getByLabel('Course URL name').fill('one-lesson-course');
  await author.getByLabel('Description').fill('A short course to test the last lesson.');
  await author.getByLabel('Subtitle').fill('A simple practice');
  await author.getByLabel('Collection').fill('Foundations');
  await author.getByLabel('Volume').fill('001');
  await author.getByLabel('Duration in days').fill('1');
  await author.getByRole('button', { name: 'Create course' }).click();
  await page.getByRole('link', { name: 'New lesson', exact: true }).click();
  await page.getByLabel('Import a lesson from JSON (optional)').setInputFiles({
    name: 'lesson.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      format: 1, title: 'Practice noticing', chapter: 'Begin', chapterOrder: 1, order: 1,
      courseLesson: { objective: 'Identify a small choice.', durationMinutes: 10, growthTool: 'identity-mapping', affirmation: 'I can notice.' },
      blocks: [
        { id: crypto.randomUUID(), kind: 'lesson', body: 'Notice a familiar choice.' },
        { id: crypto.randomUUID(), kind: 'reflection', guided: true, prompt: 'Describe the choice.' },
        { id: crypto.randomUUID(), kind: 'reflection', prompt: 'What did you notice?' },
        { id: crypto.randomUUID(), kind: 'goal', prompt: 'Set a small goal.' },
      ],
    })),
  });
  await expect(page.getByLabel('Lesson title')).toHaveValue('Practice noticing');
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await expect(page.getByText('Draft saved.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await page.getByRole('link', { name: 'Open published course' }).click();
  await page.getByRole('textbox', { name: 'Describe the choice.' }).fill('A choice to pause.');
  await page.getByRole('textbox', { name: 'What did you notice?' }).fill('There is time.');
  await page.getByRole('textbox', { name: 'My goal', exact: true }).fill('Pause again tomorrow.');
  await page.getByRole('textbox', { name: 'My first step' }).fill('Set aside a minute.');
  await page.getByRole('button', { name: 'Complete and continue' }).click();
  await expect(page).toHaveURL('/workbooks/one-lesson-course?completion=1');
  await expect(page.getByRole('heading', { name: 'Course complete' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Course completion' })).toHaveAttribute('aria-valuenow', '100');
  await page.getByRole('link', { name: 'Revisit your lessons' }).click();
  await expect(page.getByRole('textbox', { name: 'What did you notice?' })).toHaveValue('There is time.');
});
