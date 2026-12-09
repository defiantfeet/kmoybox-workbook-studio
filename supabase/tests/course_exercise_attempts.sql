begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users(id, email) values
  ('00000000-0000-4000-8000-000000000081', 'exercise-learner@example.test'),
  ('00000000-0000-4000-8000-000000000082', 'exercise-editor@example.test');
insert into public.workbook_editor_accounts values ('00000000-0000-4000-8000-000000000082');
insert into public.engine_workbooks(slug, title, summary, course) values (
  'course-exercise-test', 'Course', 'Description',
  '{"subtitle":"Subtitle","collection":"Collection","volume":"001","durationDays":1,"difficulty":"Beginner"}'
);
insert into public.engine_module_drafts(id, workbook_slug, content) values (
  '90000000-0000-4000-8000-000000000081', 'course-exercise-test',
  '{"format":1,"title":"Lesson","chapter":"Module","chapterOrder":1,"order":1,"courseLesson":{"growthTool":"identity-mapping"},
    "blocks":[]}'
);
insert into public.engine_modules(id, workbook_slug, content, revision)
  select id, workbook_slug, content, 1 from public.engine_module_drafts where id = '90000000-0000-4000-8000-000000000081';

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000081';
select is(public.save_course_exercise('course-exercise-test', '90000000-0000-4000-8000-000000000081',
  'growth:identity-mapping', 0, 1, '{"reflection":"private answer"}'), '{"status":"saved","version":1}'::jsonb, 'new attempt is saved');
select is(public.save_course_exercise('course-exercise-test', '90000000-0000-4000-8000-000000000081',
  'growth:identity-mapping', 0, 1, '{"reflection":"private answer"}'), '{"status":"saved","version":1}'::jsonb, 'replayed save is idempotent');
select is(public.save_course_exercise('course-exercise-test', '90000000-0000-4000-8000-000000000081',
  'growth:identity-mapping', 0, 1, '{"reflection":"stale draft"}'), '{"status":"conflict"}'::jsonb, 'stale save does not overwrite');
select is(public.save_course_exercise('course-exercise-test', '90000000-0000-4000-8000-000000000081',
  'growth:identity-mapping', 1, 2, '{}'), '{"status":"changed"}'::jsonb, 'lesson revision is checked');
select is(public.save_course_exercise('course-exercise-test', '90000000-0000-4000-8000-000000000081',
  'growth:habit-tracker', 1, 1, '{}'), '{"status":"unavailable"}'::jsonb, 'other growth tools cannot write to the lesson');
select is(public.export_personal_activity()#>>'{courseExerciseAttempts,0,answers,reflection}', 'private answer', 'personal export contains own attempt');
select is((select count(*) from public.engine_progress where module_id = '90000000-0000-4000-8000-000000000081'),
  0::bigint, 'exercise autosave does not modify workbook completion');
select throws_ok($$update public.course_exercise_attempts set answers = '{}'$$, '42501', null, 'direct writes are disallowed');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000082';
select is((select count(*) from public.course_exercise_attempts where course_slug = 'course-exercise-test'), 0::bigint, 'course editors cannot read another learner attempt');

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000081';
select lives_ok($$select public.delete_personal_activity()$$, 'personal reset removes course attempts');
select is((select count(*) from public.course_exercise_attempts where course_slug = 'course-exercise-test'), 0::bigint, 'reset removed the owner attempt');

select * from finish();
rollback;
