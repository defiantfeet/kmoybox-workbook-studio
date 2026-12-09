begin;

alter table public.course_learning add column if not exists completed_at timestamptz;
alter table public.engine_progress add column if not exists completed_at timestamptz;
alter table public.course_exercise_attempts add column if not exists completed_at timestamptz;
alter table public.course_exercise_attempts add column if not exists completed_revision integer;

create table if not exists public.course_assessment_attempts (
  user_id uuid not null,
  course_slug text not null,
  lesson_id uuid not null,
  exercise_key text not null,
  submission_id uuid not null,
  lesson_revision integer not null check (lesson_revision > 0),
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 150000),
  submitted_at timestamptz not null default now(),
  primary key (user_id, course_slug, lesson_id, exercise_key, submission_id),
  foreign key (user_id, course_slug, lesson_id, exercise_key)
    references public.course_exercise_attempts (user_id, course_slug, lesson_id, exercise_key) on delete cascade
);
alter table public.course_assessment_attempts enable row level security;
revoke all on public.course_assessment_attempts from public, anon, authenticated;
grant select on public.course_assessment_attempts to authenticated;
drop policy if exists course_assessments_read_own on public.course_assessment_attempts;
create policy course_assessments_read_own on public.course_assessment_attempts for select to authenticated
  using (user_id = (select auth.uid()));

create schema if not exists course_progress_private;
revoke all on schema course_progress_private from public, anon, authenticated;

create or replace function public.bump_engine_progress_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.write_version := case when tg_op = 'INSERT' then 1 else old.write_version + 1 end;
  new.completed_at := case
    when not new.completed then null
    when tg_op = 'UPDATE' and old.completed and old.revision = new.revision then coalesce(old.completed_at, old.updated_at)
    else now() end;
  return new;
end;
$$;

create or replace function course_progress_private.clear_exercise_completion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.answers is distinct from new.answers then
    new.completed_at := null;
    new.completed_revision := null;
  end if;
  return new;
end;
$$;
drop trigger if exists clear_course_exercise_completion on public.course_exercise_attempts;
create trigger clear_course_exercise_completion before update on public.course_exercise_attempts
  for each row execute function course_progress_private.clear_exercise_completion();

-- Date is tied to the current set of required published lessons.
create or replace function course_progress_private.refresh_completion(owner_id uuid, book text, enroll boolean, observed_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare total integer;
declare done integer;
declare historical timestamptz;
declare date_value timestamptz;
begin
  if not exists (select 1 from public.engine_workbooks b where b.slug = book and b.course is not null) then return; end if;
  if enroll then
    insert into public.course_learning(user_id, course_slug)
    values (owner_id, book) on conflict do nothing;
  end if;
  select c.completed_at into date_value from public.course_learning c
    where c.user_id = owner_id and c.course_slug = book for update;
  if not found then return; end if;

  select count(*), count(*) filter (where p.completed), max(coalesce(p.completed_at, p.updated_at)) filter (where p.completed)
  into total, done, historical
  from public.engine_modules m
  left join public.engine_progress p on p.module_id = m.id and p.user_id = owner_id and p.revision = m.revision
  where m.workbook_slug = book and (m.content#>'{courseLesson,required}') is distinct from 'false'::jsonb;

  update public.course_learning c set completed_at =
    case when total > 0 and done = total then coalesce(date_value, observed_at, historical) end
    where c.user_id = owner_id and c.course_slug = book
      and c.completed_at is distinct from
        case when total > 0 and done = total then coalesce(date_value, observed_at, historical) end;
end;
$$;

create or replace function course_progress_private.lesson_progress_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare course_slug text;
begin
  select m.workbook_slug into course_slug from public.engine_modules m
    where m.id = case when tg_op = 'DELETE' then old.module_id else new.module_id end;
  if course_slug is null then return null; end if;
  if tg_op = 'DELETE' then
    perform course_progress_private.refresh_completion(old.user_id, course_slug, false, now());
  elsif tg_op = 'INSERT' or old.completed is distinct from new.completed or old.revision is distinct from new.revision then
    perform course_progress_private.refresh_completion(new.user_id, course_slug, true, now());
  end if;
  return null;
end;
$$;
drop trigger if exists update_course_completion_on_progress on public.engine_progress;
create trigger update_course_completion_on_progress after insert or update or delete on public.engine_progress
  for each row execute function course_progress_private.lesson_progress_changed();

create or replace function course_progress_private.published_lessons_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare enrollment record;
begin
  for enrollment in select c.user_id, c.course_slug from public.course_learning c
    join (select distinct workbook_slug from affected_lessons) b on b.workbook_slug = c.course_slug
    order by c.course_slug, c.user_id
  loop
    perform course_progress_private.refresh_completion(enrollment.user_id, enrollment.course_slug, false, now());
  end loop;
  return null;
end;
$$;
drop trigger if exists update_course_completion_on_publish on public.engine_modules;
drop trigger if exists update_course_completion_on_revision on public.engine_modules;
drop trigger if exists update_course_completion_on_remove on public.engine_modules;
create trigger update_course_completion_on_publish after insert on public.engine_modules
  referencing new table as affected_lessons for each statement execute function course_progress_private.published_lessons_changed();
create trigger update_course_completion_on_revision after update on public.engine_modules
  referencing new table as affected_lessons for each statement execute function course_progress_private.published_lessons_changed();
create trigger update_course_completion_on_remove after delete on public.engine_modules
  referencing old table as affected_lessons for each statement execute function course_progress_private.published_lessons_changed();

create or replace function course_progress_private.record_enrollment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target_slug text;
begin
  if tg_table_name = 'workbook_purchases' then
    if new.status <> 'paid' then return null; end if;
    target_slug := new.workbook_slug;
  else
    target_slug := new.course_slug;
  end if;
  insert into public.course_learning(user_id, course_slug)
    select new.user_id, b.slug from public.engine_workbooks b where b.slug = target_slug and b.course is not null
    on conflict do nothing;
  return null;
end;
$$;
drop trigger if exists enroll_course_on_exercise on public.course_exercise_attempts;
create trigger enroll_course_on_exercise after insert on public.course_exercise_attempts
  for each row execute function course_progress_private.record_enrollment();
drop trigger if exists enroll_course_on_payment on public.workbook_purchases;
create trigger enroll_course_on_payment after insert or update of status on public.workbook_purchases
  for each row execute function course_progress_private.record_enrollment();

-- Populate enrollment and the best available completion date for existing activity.
insert into public.course_learning (user_id, course_slug, enrolled_at)
select user_id, course_slug, min(activity_at) from (
  select p.user_id, m.workbook_slug as course_slug, p.updated_at as activity_at
    from public.engine_progress p join public.engine_modules m on m.id = p.module_id
  union all select p.user_id, p.workbook_slug, p.created_at from public.workbook_purchases p where p.status = 'paid'
  union all select a.user_id, a.course_slug, a.updated_at from public.course_exercise_attempts a
) activity join public.engine_workbooks b on b.slug = activity.course_slug and b.course is not null
group by user_id, course_slug on conflict do nothing;
do $$
declare enrollment record;
begin
  for enrollment in select user_id, course_slug from public.course_learning loop
    perform course_progress_private.refresh_completion(enrollment.user_id, enrollment.course_slug, false, null);
  end loop;
end;
$$;

drop function public.my_course_progress();
create function public.my_course_progress()
returns table(slug text, lesson_count integer, completed_count integer, last_lesson_id uuid, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with enrollment as (
    select c.course_slug from public.course_learning c where c.user_id = (select auth.uid())
    union select p.workbook_slug from public.workbook_purchases p where p.user_id = (select auth.uid()) and p.status = 'paid'
    union select m.workbook_slug from public.engine_progress p join public.engine_modules m on m.id = p.module_id
      where p.user_id = (select auth.uid())
    union select a.course_slug from public.course_exercise_attempts a where a.user_id = (select auth.uid())
  )
  select b.slug,
    count(m.id) filter (where (m.content#>'{courseLesson,required}') is distinct from 'false'::jsonb)::integer,
    count(m.id) filter (where (m.content#>'{courseLesson,required}') is distinct from 'false'::jsonb and p.completed and p.revision = m.revision)::integer,
    c.last_lesson_id, c.completed_at
  from enrollment e join public.engine_workbooks b on b.slug = e.course_slug and b.course is not null
  join public.engine_modules m on m.workbook_slug = b.slug
  left join public.course_learning c on c.course_slug = b.slug and c.user_id = (select auth.uid())
  left join public.engine_progress p on p.module_id = m.id and p.user_id = (select auth.uid())
  where public.engine_is_published(b.slug) and public.engine_can_read_workbook(b.slug)
  group by b.slug, c.last_lesson_id, c.completed_at
  order by b.slug;
$$;

create or replace function course_progress_private.has_response(value jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
begin
  return case jsonb_typeof(value)
    when 'string' then (value #>> '{}') ~ '[^[:space:]]'
    when 'boolean' then value = 'true'::jsonb
    when 'number' then true
    when 'array' then exists (select 1 from jsonb_array_elements(value) item where course_progress_private.has_response(item))
    when 'object' then exists (select 1 from jsonb_each(value) item where item.key <> 'id' and course_progress_private.has_response(item.value))
    else false end;
end;
$$;

create or replace function public.submit_course_exercise(book_slug text, lesson uuid, instance text, expected integer,
  content_revision integer, response jsonb, submission uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
declare result jsonb;
declare definition jsonb;
declare is_assessment boolean;
declare stamp timestamptz := now();
begin
  if owner_id is null or submission is null then return jsonb_build_object('status', 'invalid'); end if;
  if not course_progress_private.has_response(response) then return jsonb_build_object('status', 'invalid'); end if;
  result := public.save_course_exercise(book_slug, lesson, instance, expected, content_revision, response);
  if result->>'status' <> 'saved' then return result; end if;

  -- The draft save can be a no-op. Lock the attempt before making completion or history changes.
  perform 1 from public.course_exercise_attempts a
    where a.user_id = owner_id and a.course_slug = book_slug and a.lesson_id = lesson
      and a.exercise_key = instance and a.version = (result->>'version')::integer for update;
  if not found then return jsonb_build_object('status', 'conflict'); end if;

  select item into definition from public.engine_modules m,
    lateral jsonb_array_elements(case when jsonb_typeof(m.content#>'{courseLesson,activities}') = 'array'
      then m.content#>'{courseLesson,activities}' else '[]'::jsonb end) item
    where m.id = lesson and instance = 'custom:' || (item->>'id');
  is_assessment := coalesce(definition->'assessment' = 'true'::jsonb, false);
  if is_assessment then
    if exists (select 1 from jsonb_array_elements(definition->'fields') field
      where not course_progress_private.has_response(response -> (field->>'id'))) then
      return jsonb_build_object('status', 'invalid');
    end if;
    insert into public.course_assessment_attempts(user_id, course_slug, lesson_id, exercise_key, submission_id, lesson_revision, answers)
      values (owner_id, book_slug, lesson, instance, submission, content_revision, response)
      on conflict do nothing;
  end if;
  update public.course_exercise_attempts a set completed_revision = content_revision,
    completed_at = case when a.completed_revision = content_revision then a.completed_at else stamp end
    where a.user_id = owner_id and a.course_slug = book_slug and a.lesson_id = lesson and a.exercise_key = instance;
  return result || jsonb_build_object('completed', true, 'assessmentCount',
    case when is_assessment then (select count(*) from public.course_assessment_attempts a
      where a.user_id = owner_id and a.course_slug = book_slug and a.lesson_id = lesson and a.exercise_key = instance) end);
end;
$$;

drop function public.course_overview(text);
create function public.course_overview(book_slug text)
returns table(id uuid, chapter text, chapter_order integer, lesson_order integer, title text, objective text, minutes integer, required boolean)
language sql stable security definer set search_path = '' as $$
  select m.id, m.content->>'chapter', (m.content->>'chapterOrder')::integer, (m.content->>'order')::integer,
    m.content->>'title', m.content#>>'{courseLesson,objective}', (m.content#>>'{courseLesson,durationMinutes}')::integer,
    (m.content#>'{courseLesson,required}') is distinct from 'false'::jsonb
  from public.engine_modules m join public.engine_workbooks b on b.slug = m.workbook_slug
  where (select auth.uid()) is not null and m.workbook_slug = book_slug and b.course is not null
    and public.engine_is_published(book_slug)
  order by 3, 4, 1;
$$;

create or replace function public.course_builder_stats(book_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  with lessons as (
    select m.id, m.revision from public.engine_modules m join public.engine_workbooks b on b.slug = m.workbook_slug
    where m.workbook_slug = book_slug and b.course is not null
      and (m.content#>'{courseLesson,required}') is distinct from 'false'::jsonb
  ), activity as (
    select p.user_id, count(*) filter (where p.completed and p.revision = l.revision) as done
    from public.engine_progress p join lessons l on l.id = p.module_id group by p.user_id
  ), enrolled as (
    select user_id from activity
    union select user_id from public.workbook_purchases where workbook_slug = book_slug and status = 'paid'
    union select user_id from public.course_learning where course_slug = book_slug
    union select user_id from public.course_exercise_attempts where course_slug = book_slug
  )
  select jsonb_build_object('enrolled', (select count(*) from enrolled),
    'completed', (select count(*) from activity where done = (select count(*) from lessons))) into result;
  return result;
end;
$$;

create or replace function public.course_assessment_counts(book text, lesson uuid)
returns table(exercise_key text, attempts integer)
language sql stable security invoker set search_path = '' as $$
  select a.exercise_key, count(*)::integer from public.course_assessment_attempts a
  where a.user_id = (select auth.uid()) and a.course_slug = book and a.lesson_id = lesson
  group by a.exercise_key;
$$;

create or replace function public.export_workbook_activity()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'workbookResponses', coalesce((select jsonb_agg(to_jsonb(r) - 'user_id' order by r.prompt_id)
      from public.responses r where r.user_id = (select auth.uid())), '[]'::jsonb),
    'moduleResponses', coalesce((select jsonb_agg(to_jsonb(p) - 'user_id' order by p.updated_at)
      from public.engine_progress p where p.user_id = (select auth.uid())), '[]'::jsonb),
    'courseExerciseAttempts', coalesce((select jsonb_agg(to_jsonb(a) - 'user_id' order by a.updated_at, a.lesson_id, a.exercise_key)
      from public.course_exercise_attempts a where a.user_id = (select auth.uid())), '[]'::jsonb),
    'courseAssessments', coalesce((select jsonb_agg(to_jsonb(a) - 'user_id' order by a.submitted_at, a.submission_id)
      from public.course_assessment_attempts a where a.user_id = (select auth.uid())), '[]'::jsonb),
    'courseLearning', coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.course_slug)
      from public.course_learning c where c.user_id = (select auth.uid())), '[]'::jsonb));
$$;

create or replace function public.delete_workbook_responses()
returns void language plpgsql security invoker set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null then raise exception 'Sign-in required' using errcode = '42501'; end if;
  delete from public.responses where user_id = owner_id;
  delete from public.engine_progress where user_id = owner_id;
  delete from public.course_exercise_attempts where user_id = owner_id;
end;
$$;

-- Keep the existing account export contract and add assessment history.
create or replace function public.export_personal_activity()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select course_learning_private.export_personal_activity() || public.export_workbook_activity();
$$;

revoke all on all functions in schema course_progress_private from public, anon, authenticated;
revoke all on function public.submit_course_exercise(text, uuid, text, integer, integer, jsonb, uuid),
  public.my_course_progress(), public.course_overview(text), public.course_assessment_counts(text, uuid), public.export_workbook_activity(), public.delete_workbook_responses() from public, anon, authenticated;
grant execute on function public.submit_course_exercise(text, uuid, text, integer, integer, jsonb, uuid),
  public.my_course_progress(), public.course_overview(text), public.course_assessment_counts(text, uuid), public.export_workbook_activity(), public.delete_workbook_responses() to authenticated;

commit;
