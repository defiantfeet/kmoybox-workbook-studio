begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000061', 'course-editor@example.test'),
  ('00000000-0000-4000-8000-000000000062', 'course-learner@example.test');
insert into public.workbook_editor_accounts values ('00000000-0000-4000-8000-000000000061');
insert into public.engine_workbooks(slug, title, summary, course) values (
  'course-builder-test', 'Initial title', 'Description',
  '{"subtitle":"Subtitle","collection":"Collection","volume":"001","durationDays":1,"difficulty":"Beginner"}'
);
insert into public.engine_module_drafts(id, workbook_slug, content) values (
  '90000000-0000-4000-8000-000000000001', 'course-builder-test',
  '{"format":1,"title":"Lesson","chapter":"Module","chapterOrder":1,"order":1,
    "courseLesson":{"objective":"Objective","durationMinutes":10,"growthTool":"identity-mapping","affirmation":"Affirmation"},
    "blocks":[{"id":"90000000-0000-4000-8000-000000000011","kind":"lesson","body":"Learn"},
      {"id":"90000000-0000-4000-8000-000000000012","kind":"reflection","prompt":"Explore","guided":true},
      {"id":"90000000-0000-4000-8000-000000000013","kind":"reflection","prompt":"Reflect"},
      {"id":"90000000-0000-4000-8000-000000000014","kind":"goal","prompt":"Act"}]}'
);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
select throws_ok($$select public.course_builder_command('course-builder-test', 0, 'archive', '{}')$$,
  '42501', null, 'learners cannot change course visibility');
select throws_ok($$select public.save_course_builder_lesson('course-builder-test', '90000000-0000-4000-8000-000000000001', 1, '{}')$$,
  '42501', null, 'learners cannot change lesson drafts');
select throws_ok($$select public.course_builder_stats('course-builder-test')$$, '42501', null, 'learners cannot read admin statistics');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000061';
select is(public.course_builder_command('course-builder-test', 0, 'settings', '{
  "title":"Scheduled title","summary":"Description","amount":0,"mime":"image/png","image":"iVBORw0KGgo=",
  "course":{"subtitle":"Subtitle","collection":"Collection","volume":"001","durationDays":1,"difficulty":"Beginner"}}'),
  true, 'editor can save draft settings and a cover');
select is(public.course_builder_command('course-builder-test', 0, 'archive', '{}'), false, 'stale editor commands are rejected');
select is(public.course_builder_command('course-builder-test', 1, 'schedule', jsonb_build_object(
  'versions', '{"90000000-0000-4000-8000-000000000001":1}'::jsonb, 'at', now() + interval '1 day')),
  true, 'editor can schedule a saved snapshot');
select is((select title from public.engine_workbooks where slug = 'course-builder-test'), 'Initial title', 'scheduling leaves current metadata intact');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
select is((select count(*) from public.course_covers where workbook_slug = 'course-builder-test'), 0::bigint, 'draft cover is private');
select is((select count(*) from public.workbook_storefront() where slug = 'course-builder-test'), 0::bigint, 'future publication is hidden');

reset role;
update public.course_builder_state set release_at = now() - interval '1 second' where slug = 'course-builder-test';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
do $$ begin perform public.sync_course_releases(); end $$;
select is((select title from public.workbook_storefront() where slug = 'course-builder-test'), 'Scheduled title', 'a due release becomes available');
select is((select count(*) from public.course_covers where workbook_slug = 'course-builder-test'), 1::bigint, 'the published cover is visible');
insert into public.engine_progress(user_id, module_id, revision, answers) values (
  '00000000-0000-4000-8000-000000000062', '90000000-0000-4000-8000-000000000001', 1,
  '{"90000000-0000-4000-8000-000000000012":"Private"}'
);

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000061';
select is(public.course_builder_stats('course-builder-test'), '{"enrolled":1,"completed":0}'::jsonb, 'statistics contain only counts');
select is((select count(*) from public.engine_progress where module_id = '90000000-0000-4000-8000-000000000001'),
  0::bigint, 'editors still cannot read private learner answers');
select is(public.course_builder_command('course-builder-test', 3, 'archive', '{}'), true, 'editors can archive courses');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000062';
select is((select count(*) from public.workbook_storefront() where slug = 'course-builder-test'), 0::bigint, 'archived courses are hidden');
select * from finish();
rollback;
