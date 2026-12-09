begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id,email) values
  ('00000000-0000-4000-8000-000000009001','academic-editor@example.test'),
  ('00000000-0000-4000-8000-000000009002','academic-member@example.test');
insert into public.workbook_editor_accounts values ('00000000-0000-4000-8000-000000009001');
insert into public.engine_workbooks(slug,title,summary,course) values ('reference-fixture','Reference fixture','Synthetic fixture',
  '{"subtitle":"Foundations","collection":"QA","volume":"01","durationDays":1,"difficulty":"Beginner"}');
insert into public.engine_module_drafts(id,workbook_slug,content) values
  ('00000000-0000-4000-8000-000000009003','reference-fixture',
   '{"format":1,"title":"A lesson","chapter":"Basics","chapterOrder":1,"order":1,"courseLesson":{"objective":"Practice","durationMinutes":5,"growthTool":"identity-mapping","affirmation":"I can practice."},"blocks":[{"id":"00000000-0000-4000-8000-000000009004","kind":"lesson","body":"A private fixture"}]}');

set local role anon;
select is(public.public_course_academics('reference-fixture'), null::jsonb, 'public bibliography never exposes a draft');
select throws_ok($$select * from public.academic_reference_library$$,'42501',null,'anonymous visitors cannot read the library');
reset role;

set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000009002';
select throws_ok($$select public.update_course_academics('reference-fixture','[]')$$,'42501',null,'members cannot edit foundations');
select throws_ok($$insert into public.academic_reference_library values ('private','{"id":"private"}')$$,'42501',null,'members cannot insert library items');
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000009001';
select is(public.update_course_academics('reference-fixture',
  '[{"id":"00000000-0000-4000-8000-000000009003","version":1,"bibliography":[{"id":"verified","verifiedOn":"2026-12-08","verificationSource":"https://example.test/source"},{"id":"flagged","verifiedOn":"2026-12-08","verificationSource":"https://example.test/review","reviewRequired":true}]}]'),
  true,'editors can save a bibliography draft');
select is(public.update_course_academics('reference-fixture',
  '[{"id":"00000000-0000-4000-8000-000000009003","version":1,"bibliography":[]}]'),
  false,'editing a stale draft is rejected');
reset role;

insert into public.engine_modules(id,workbook_slug,content,revision)
select id,workbook_slug,content,edit_version from public.engine_module_drafts where workbook_slug='reference-fixture';
set local role anon;
select is(public.public_course_academics('reference-fixture')->'references'->0->>'id','verified','visitors can read verified references');
select is(jsonb_array_length(public.public_course_academics('reference-fixture')->'references'),1,'flagged sources are omitted after release');
reset role;
select * from finish();
rollback;
