begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

insert into auth.users(id, email) values
  ('00000000-0000-4000-8000-000000000091', 'course-learner@example.test'),
  ('00000000-0000-4000-8000-000000000092', 'course-other@example.test');

insert into public.engine_workbooks(slug, title, summary, course, requires_purchase)
values ('learning-test', 'Course', 'Description',
  '{"subtitle":"Subtitle","collection":"Collection","volume":"001","durationDays":1,"difficulty":"Beginner"}', true);
insert into public.engine_module_drafts(id, workbook_slug, content) values (
  '90000000-0000-4000-8000-000000000091', 'learning-test',
  '{"format":1,"title":"Lesson","chapter":"Module","chapterOrder":1,"order":1,"courseLesson":{"growthTool":"identity-mapping","objective":"Learn","durationMinutes":10},
    "blocks":[{"id":"90000000-0000-4000-8000-000000000093","kind":"reflection","prompt":"Reflect"}]}'
);
insert into public.engine_modules(id, workbook_slug, content, revision)
  select id, workbook_slug, content, 1 from public.engine_module_drafts where id = '90000000-0000-4000-8000-000000000091';

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000091';
select is((select count(*) from public.engine_modules where workbook_slug = 'learning-test'), 0::bigint, 'paid lesson content is private until purchased');
select is((select count(*) from public.course_overview('learning-test')), 1::bigint, 'published paid course has a readable curriculum');
select is(public.record_course_visit('learning-test', null, null), false, 'a course visit cannot bypass paid access');

reset role;
insert into public.workbook_purchases(user_id, workbook_slug, title, stripe_price_id, amount, currency, status)
  values ('00000000-0000-4000-8000-000000000091', 'learning-test', 'Course', 'price_course_test', 100, 'usd', 'paid');

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000091';
select is(public.record_course_visit('learning-test', '90000000-0000-4000-8000-000000000091', '2026-01-01 15:00Z'),
  true, 'purchaser can record a lesson visit without answering');
select is((select last_lesson_id from public.my_course_progress() where slug = 'learning-test'), '90000000-0000-4000-8000-000000000091'::uuid,
  'resume stores the visited lesson');

select is(public.save_course_lesson('learning-test', '90000000-0000-4000-8000-000000000091', 1, 0,
  '{"90000000-0000-4000-8000-000000000093":"Private response"}', true, true)->>'status', 'saved', 'purchaser can complete the lesson');
select is(public.save_course_lesson('learning-test', '90000000-0000-4000-8000-000000000091', 1, 0,
  '{"90000000-0000-4000-8000-000000000093":"Stale response"}', false, true)->>'status', 'conflict', 'stale autosave leaves the saved response intact');
select is((select completed_count from public.my_course_progress() where slug = 'learning-test'), 1, 'course progress reflects current completion');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000092';
select is((select count(*) from public.course_learning where course_slug = 'learning-test'), 0::bigint, 'other learners cannot read visit history');
select is((select count(*) from public.engine_progress where module_id = '90000000-0000-4000-8000-000000000091'),
  0::bigint, 'other learners cannot read lesson responses');
select * from finish();
rollback;
