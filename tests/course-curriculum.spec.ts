import { expect, test } from '@playwright/test';
import { beyondTheBox, beyondTheBoxBibliography, beyondTheBoxIdentityReflection } from '../content/beyond-the-box';
import { beyondTheBoxDraft } from '../lib/workbooks/course-draft';
import { lessonActivities } from '../lib/workbooks/course-tool-catalog';
import { identityReflectionIds } from '../lib/workbooks/identity-reflection';

const { book, drafts } = beyondTheBoxDraft();
const customer = '/workbooks/' + book.slug;

test('the draft faithfully maps all 21 source lessons and both assessments', () => {
  expect(beyondTheBox.modules).toHaveLength(7);
  expect(beyondTheBoxBibliography).toHaveLength(16);
  const dois = beyondTheBoxBibliography.flatMap(item => item.doi ? [item.doi.toLowerCase()] : []);
  expect(new Set(dois).size).toBe(dois.length);
  expect(beyondTheBoxBibliography.find(item => item.id === 'beck-cbt')).toMatchObject({
    year: 2021, edition: '3rd', verificationSource: expect.stringContaining('/excerpts/beck4_ch11.pdf'),
  });
  expect(new Set(beyondTheBoxBibliography.map(item => item.id)).size).toBe(beyondTheBoxBibliography.length);
  expect(drafts.flatMap(item => item.draft.courseLesson?.foundations?.flatMap(entry => entry.references.map(source => source.id)) ?? []).sort()
    .filter((value, index, array) => index === 0 || value !== array[index - 1]))
    .toEqual(beyondTheBoxBibliography.map(source => source.id).sort());
  expect(drafts).toHaveLength(21);
  expect(new Set(drafts.map(item => item.id)).size).toBe(21);
  expect(drafts.every(item => item.published === null && item.revision === 0)).toBe(true);
  for (const [chapterIndex, [chapter, lessons]] of beyondTheBox.modules.entries()) {
    expect(lessons).toHaveLength(3);
    for (const [lessonIndex, content] of lessons.entries()) {
      const [title, objective, durationMinutes, body, guided, tool, reflection, action, affirmation] = content;
      expect(content.every(value => typeof value === 'number' ? value > 0 : value.trim().length > 0)).toBe(true);
      const { draft } = drafts[chapterIndex * 3 + lessonIndex];
      expect(draft).toMatchObject({
        title, chapter, chapterOrder: chapterIndex + 1, order: lessonIndex + 1,
        courseLesson: { objective, durationMinutes, growthTool: tool, affirmation },
      });
      expect(draft.blocks.map(({ id: _id, ...block }) => block)).toEqual([
        { kind: 'lesson', body },
        { kind: 'reflection', prompt: guided, guided: true },
        { kind: 'reflection', prompt: reflection },
        { kind: 'goal', prompt: action },
      ]);
      expect(lessonActivities(draft)[0]).toMatchObject({ key: 'growth:' + tool, tool });
    }
  }
  for (const [index, key] of [[0, identityReflectionIds.initial], [20, identityReflectionIds.final]] as const) {
    const assessment = drafts[index].draft.courseLesson?.activities?.find(item => item.id === key);
    expect(assessment?.assessment).toBe(true);
    expect(assessment?.fields.map(field => field.label)).toEqual(beyondTheBoxIdentityReflection.statements);
    expect(assessment?.fields).toHaveLength(10);
  }
});

test('all assigned Growth tools render and save a private answer on a phone', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/content-editor?workbook=' + book.slug);
  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('link', { name: 'Open published course' })).toBeVisible();
  const tools = Map.groupBy(drafts, item => item.draft.courseLesson!.growthTool);
  expect(tools.size).toBe(15);

  for (const [slug, [lesson]] of tools) {
    await test.step(slug, async () => {
      const activity = lessonActivities(lesson.draft)[0];
      const route = customer + '?module=' + lesson.id;
      await page.goto(route + '&activity=' + encodeURIComponent(activity.key));
      await expect(page.getByRole('heading', { name: activity.title, exact: true })).toBeVisible();
      await expect(page.getByText('Responses save as you work.', { exact: true })).toBeVisible();
      const field = activity.fields.find(item => item.kind === 'short' || item.kind === 'journal')
        ?? activity.fields.find(item => item.kind === 'table');
      if (!field) throw new Error('Expected a text or table field for ' + slug);
      if (field.kind === 'table') {
        await page.getByRole('group', { name: field.label, exact: true }).getByRole('button', { name: 'Add row', exact: true }).click();
      }
      const input = page.getByRole('textbox', { name: field.kind === 'table' ? field.columns[0] : field.label, exact: true });
      const answer = 'QA synthetic ' + slug;
      await input.fill(answer);
      await expect(page.getByText('Responses saved.', { exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByText('Saved responses loaded.', { exact: true })).toBeVisible();
      await expect(input).toHaveValue(answer);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      await page.getByRole('link', { name: 'Return to lesson', exact: true }).click();
      await expect(page).toHaveURL(route);
    });
  }
});

test('draft references are private until release and available from every course surface afterwards', async ({ page }) => {
  const editor = '/content-editor?workbook=' + book.slug;
  const references = '/course-references/' + book.slug;
  expect((await page.request.get(references)).status()).toBe(404);
  await page.goto(editor);
  await page.getByRole('link', { name: 'References & Psychological Foundations' }).click();
  await expect(page).toHaveURL(references + '?draft=1');
  await expect(page.getByRole('heading', { name: 'References & Psychological Foundations' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Bibliography' }).getByRole('listitem')).toHaveCount(beyondTheBoxBibliography.length);
  await page.goto(editor);
  await page.getByRole('button', { name: 'Publish course drafts' }).click();
  await expect(page.getByRole('link', { name: 'Open published course' })).toBeVisible();
  await page.goto(customer + '?module=' + drafts[0].id);
  await expect(page.getByText(/\(McAdams, 2001; Wood et al\., 2008\)\./).first()).toBeVisible();
  await page.getByText('Psychological Foundations & Further Reading', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Narrative identity and authenticity' })).toBeVisible();
  await page.getByRole('link', { name: 'References & Psychological Foundations' }).last().click();
  await expect(page).toHaveURL(references);
  await expect(page.getByRole('region', { name: 'Bibliography' }).getByRole('listitem')).toHaveCount(beyondTheBoxBibliography.length);
  for (const route of ['?overview=1', '?completion=1']) {
    await page.goto(customer + route);
    await expect(page.getByRole('link', { name: 'References & Psychological Foundations' })).toBeVisible();
  }
});
