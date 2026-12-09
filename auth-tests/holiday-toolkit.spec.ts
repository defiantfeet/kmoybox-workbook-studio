import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';

test('Holiday Toolkit print edition requires an active entitlement', async ({ page, request }) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  test.skip(!url || !key, 'Local Supabase test credentials are required.');
  if (!url || !key || new URL(url).hostname !== '127.0.0.1') throw new Error('Use an isolated loopback database.');
  const service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const slug = 'holiday-boundaries-toolkit';
  const prefix = new URL(process.env.STUDIO_AUTH_TEST_URL ?? 'http://localhost:3000').pathname.replace(/\/$/, '');
  const pdfRoute = prefix + '/workbook-pdf/' + slug + '?edition=print';
  const moduleId = crypto.randomUUID();
  const email = crypto.randomUUID() + '@example.test';
  const password = 'Synthetic-' + crypto.randomUUID();
  const existing = await service.from('engine_workbooks').select('slug').eq('slug', slug).maybeSingle();
  expect(existing.error).toBeNull();
  expect(existing.data, 'Use a local database without an existing Holiday Toolkit record.').toBeNull();
  const member = await service.auth.admin.createUser({ email, password, email_confirm: true });
  expect(member.error).toBeNull();
  const owner = member.data.user!.id;
  const pdf = Buffer.from('%PDF-1.4\n% Synthetic Holiday Toolkit fixture\n%%EOF\n');
  try {
    expect((await service.from('engine_workbooks').insert({ slug, title: 'Holiday Toolkit', summary: 'Synthetic fixture', requires_purchase: true })).error).toBeNull();
    const lesson = { id: moduleId, workbook_slug: slug, content: {
      format: 1, title: 'Plan a boundary', chapter: 'Plan', chapterOrder: 1, order: 1,
      blocks: [{ id: crypto.randomUUID(), kind: 'lesson', body: 'Private example text.' }],
    } };
    expect((await service.from('engine_module_drafts').insert(lesson)).error).toBeNull();
    expect((await service.from('engine_modules').insert({ ...lesson, revision: 1 })).error).toBeNull();
    expect((await service.from('workbook_prices').insert({ workbook_slug: slug, stripe_price_id: 'price_holiday_synthetic', amount: 900 })).error).toBeNull();
    expect((await service.from('workbook_print_editions').insert({ workbook_slug: slug, pdf_base64: pdf.toString('base64') })).error).toBeNull();
    expect((await request.get(pdfRoute, { maxRedirects: 0 })).headers()['content-type'] ?? '').not.toContain('application/pdf');
    await page.goto(prefix + '/login');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(value => value.pathname === prefix + '/' && !value.search);
    expect((await page.request.get(pdfRoute)).status()).toBe(404);

    const purchase = await service.rpc('reserve_workbook_checkout', { owner_id: owner, book_slug: slug });
    expect(purchase.error).toBeNull();
    const id = purchase.data.id;
    const event = {
      event_id: 'evt_holiday_paid_' + id, purchase_id: id, session_id: 'cs_test_holiday_' + id, payment_id: 'pi_holiday_' + id,
      payment_state: 'paid', received_amount: 900, payment_currency: 'usd', refund_total: 0,
    };
    expect((await service.rpc('record_workbook_payment', event)).data).toBe('recorded');
    await page.goto(prefix + '/workbooks/' + slug + '?module=' + moduleId);
    await expect(page.getByRole('link', { name: 'Download printable toolkit (PDF)' })).toBeVisible();
    const response = await page.request.get(pdfRoute);
    expect(response.ok()).toBe(true);
    expect(response.headers()['content-type']).toContain('application/pdf');
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(await response.body()).toEqual(pdf);

    expect((await service.rpc('record_workbook_payment', {
      ...event, event_id: 'evt_holiday_refund_' + id, payment_state: 'refund', refund_total: 900,
    })).data).toBe('recorded');
    expect((await page.request.get(pdfRoute)).status()).toBe(404);
  } finally {
    await service.auth.admin.deleteUser(owner);
    await service.from('engine_workbooks').delete().eq('slug', slug);
  }
});
