begin;

create table if not exists public.course_learning (
  user_id uuid not null references auth.users on delete cascade,
  course_slug text not null references public.engine_workbooks on delete cascade,
  enrolled_at timestamptz not null default now(),
  last_lesson_id uuid references public.engine_modules on delete set null,
  last_visited_at timestamptz,
  primary key (user_id, course_slug)
);
create index if not exists course_learning_enrollment on public.course_learning(course_slug);
alter table public.course_learning enable row level security;
revoke all on public.course_learning from public, anon, authenticated;
grant select, delete on public.course_learning to authenticated;
drop policy if exists course_learning_read_own on public.course_learning;
drop policy if exists course_learning_delete_own on public.course_learning;
create policy course_learning_read_own on public.course_learning for select to authenticated using (user_id = (select auth.uid()));
create policy course_learning_delete_own on public.course_learning for delete to authenticated using (user_id = (select auth.uid()));

alter table public.engine_progress add column if not exists write_version integer not null default 1;
create or replace function public.bump_engine_progress_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.write_version := case when tg_op = 'INSERT' then 1 else old.write_version + 1 end;
  return new;
end;
$$;
drop trigger if exists bump_engine_progress_version on public.engine_progress;
create trigger bump_engine_progress_version before insert or update on public.engine_progress
for each row execute function public.bump_engine_progress_version();

create function public.record_course_visit(book_slug text, lesson uuid, visited_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
declare stamp timestamptz := case when lesson is not null then least(coalesce(visited_at, now()), now()) end;
begin
  if owner_id is null or not public.engine_can_read_workbook(book_slug) or not exists (
    select 1 from public.engine_workbooks b where b.slug = book_slug and b.course is not null
  ) then return false; end if;
  if lesson is not null and not exists (select 1 from public.engine_modules m where m.id = lesson and m.workbook_slug = book_slug) then
    return false;
  end if;
  insert into public.course_learning(user_id, course_slug, last_lesson_id, last_visited_at)
  values (owner_id, book_slug, lesson, stamp)
  on conflict (user_id, course_slug) do update
  set last_lesson_id = excluded.last_lesson_id, last_visited_at = excluded.last_visited_at
  where excluded.last_visited_at is not null and
    (course_learning.last_visited_at is null or course_learning.last_visited_at < excluded.last_visited_at);
  return true;
end;
$$;

-- Offer metadata is deliberately separate from protected lesson content.
create function public.course_overview(book_slug text)
returns table(id uuid, chapter text, chapter_order integer, lesson_order integer, title text, objective text, minutes integer)
language sql stable security definer set search_path = '' as $$
  select m.id, m.content->>'chapter', (m.content->>'chapterOrder')::integer, (m.content->>'order')::integer,
    m.content->>'title', m.content#>>'{courseLesson,objective}', (m.content#>>'{courseLesson,durationMinutes}')::integer
  from public.engine_modules m join public.engine_workbooks b on b.slug = m.workbook_slug
  where (select auth.uid()) is not null and m.workbook_slug = book_slug and b.course is not null
    and public.engine_is_published(book_slug)
  order by 3, 4, 1;
$$;

create function public.my_course_progress()
returns table(slug text, lesson_count integer, completed_count integer, last_lesson_id uuid)
language sql stable security definer set search_path = '' as $$
  with enrollment as (
    select c.course_slug from public.course_learning c where c.user_id = (select auth.uid())
    union select p.workbook_slug from public.workbook_purchases p where p.user_id = (select auth.uid()) and p.status = 'paid'
    union select m.workbook_slug from public.engine_progress p join public.engine_modules m on m.id = p.module_id
      where p.user_id = (select auth.uid())
    union select a.course_slug from public.course_exercise_attempts a where a.user_id = (select auth.uid())
  )
  select b.slug, count(m.id)::integer, count(m.id) filter (where p.completed and p.revision = m.revision)::integer,
    c.last_lesson_id
  from enrollment e join public.engine_workbooks b on b.slug = e.course_slug and b.course is not null
  join public.engine_modules m on m.workbook_slug = b.slug
  left join public.course_learning c on c.course_slug = b.slug and c.user_id = (select auth.uid())
  left join public.engine_progress p on p.module_id = m.id and p.user_id = (select auth.uid())
  where public.engine_is_published(b.slug) and public.engine_can_read_workbook(b.slug)
  group by b.slug, c.last_lesson_id
  order by b.slug;
$$;

create function public.save_course_lesson(book_slug text, lesson uuid, content_revision integer, expected integer,
  response jsonb, complete boolean, valid_complete boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
declare unit public.engine_modules%rowtype;
declare prior public.engine_progress%rowtype;
declare saved public.engine_progress%rowtype;
declare done boolean;
begin
  if owner_id is null or expected is null or expected not between 0 and 2147483646
    or response is null or jsonb_typeof(response) <> 'object' then return jsonb_build_object('status', 'invalid'); end if;
  perform 1 from public.engine_workbooks b where b.slug = book_slug and b.course is not null for share;
  if not found or not public.engine_can_read_workbook(book_slug) then return jsonb_build_object('status', 'unavailable'); end if;
  select * into unit from public.engine_modules where id = lesson and workbook_slug = book_slug for share;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  if unit.revision is distinct from content_revision then return jsonb_build_object('status', 'changed'); end if;
  select * into prior from public.engine_progress where module_id = lesson and user_id = owner_id for update;
  done := coalesce(valid_complete, false) and
    (coalesce(complete, false) or coalesce(prior.completed and prior.revision = content_revision, false));
  if found and prior.answers = response and prior.revision = content_revision and prior.completed = done then
    return jsonb_build_object('status', 'saved', 'version', prior.write_version, 'completed', done);
  end if;
  if coalesce(prior.write_version, 0) <> expected then return jsonb_build_object('status', 'conflict'); end if;
  if expected = 0 then
    insert into public.engine_progress(user_id, module_id, revision, answers, completed)
    values (owner_id, lesson, content_revision, response, done)
    on conflict do nothing returning * into saved;
  else
    update public.engine_progress set revision = content_revision, answers = response, completed = done
      where module_id = lesson and user_id = owner_id and write_version = expected returning * into saved;
  end if;
  if not found then return jsonb_build_object('status', 'conflict'); end if;
  return jsonb_build_object('status', 'saved', 'version', saved.write_version, 'completed', saved.completed,
    'completionChanged', saved.completed is distinct from coalesce(prior.completed and prior.revision = content_revision, false));
end;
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

revoke all on function public.record_course_visit(text, uuid, timestamptz), public.course_overview(text), public.my_course_progress(),
  public.save_course_lesson(text, uuid, integer, integer, jsonb, boolean, boolean) from public, anon, authenticated;
grant execute on function public.record_course_visit(text, uuid, timestamptz), public.course_overview(text), public.my_course_progress(),
  public.save_course_lesson(text, uuid, integer, integer, jsonb, boolean, boolean) to authenticated;

create schema if not exists course_learning_private;
revoke all on schema course_learning_private from public, anon;
grant usage on schema course_learning_private to authenticated;
do $$
begin
  if to_regprocedure('course_learning_private.export_personal_activity()') is null then
    alter function public.export_personal_activity() set schema course_learning_private;
    alter function public.delete_personal_activity() set schema course_learning_private;
  end if;
end;
$$;
create or replace function public.export_personal_activity()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select course_learning_private.export_personal_activity() || jsonb_build_object('courseLearning',
    coalesce((select jsonb_agg(to_jsonb(c) - 'user_id' order by c.enrolled_at, c.course_slug)
      from public.course_learning c where c.user_id = (select auth.uid())), '[]'::jsonb));
$$;
create or replace function public.delete_personal_activity()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform course_learning_private.delete_personal_activity();
  delete from public.course_learning where user_id = (select auth.uid());
end;
$$;
revoke all on function public.export_personal_activity(), public.delete_personal_activity() from public, anon, authenticated;
grant execute on function public.export_personal_activity(), public.delete_personal_activity() to authenticated;

commit;
