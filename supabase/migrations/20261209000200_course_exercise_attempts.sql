begin;

create table if not exists public.course_exercise_attempts (
  user_id uuid not null references auth.users on delete cascade,
  course_slug text not null references public.engine_workbooks on delete cascade,
  lesson_id uuid not null references public.engine_modules on delete cascade,
  exercise_key text not null check (exercise_key ~ '^(growth:[a-z0-9-]{1,64}|custom:[a-f0-9-]{36})$'),
  answers jsonb not null check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 150000),
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, course_slug, lesson_id, exercise_key)
);
alter table public.course_exercise_attempts enable row level security;
revoke all on public.course_exercise_attempts from public, anon, authenticated;
grant select, delete on public.course_exercise_attempts to authenticated;
drop policy if exists course_exercise_read_own on public.course_exercise_attempts;
drop policy if exists course_exercise_delete_own on public.course_exercise_attempts;
create policy course_exercise_read_own on public.course_exercise_attempts for select to authenticated
  using (user_id = (select auth.uid()));
create policy course_exercise_delete_own on public.course_exercise_attempts for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.save_course_exercise(book_slug text, lesson uuid, instance text, expected integer,
  content_revision integer, response jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
declare unit public.engine_modules%rowtype;
declare previous public.course_exercise_attempts%rowtype;
declare saved integer;
begin
  if owner_id is null then raise exception 'Sign-in required' using errcode = '42501'; end if;
  if response is null or jsonb_typeof(response) <> 'object' or octet_length(response::text) > 150000
    or expected is null or expected not between 0 and 2147483646 then
    return jsonb_build_object('status', 'invalid');
  end if;
  perform 1 from public.engine_workbooks b where b.slug = book_slug and b.course is not null for share;
  if not found or not public.engine_can_read_workbook(book_slug) then
    return jsonb_build_object('status', 'unavailable');
  end if;
  select m.* into unit from public.engine_modules m where m.id = lesson and m.workbook_slug = book_slug for share;
  if not found or unit.content->'courseLesson' is null then return jsonb_build_object('status', 'unavailable'); end if;
  if unit.revision is distinct from content_revision then return jsonb_build_object('status', 'changed'); end if;
  if not coalesce(instance = 'growth:' || (unit.content#>>'{courseLesson,growthTool}'), false)
    and not exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(unit.content#>'{courseLesson,activities}') = 'array'
        then unit.content#>'{courseLesson,activities}' else '[]'::jsonb end) item
      where instance = 'custom:' || (item->>'id')
    ) then return jsonb_build_object('status', 'unavailable');
  end if;

  if expected = 0 then
    insert into public.course_exercise_attempts(user_id, course_slug, lesson_id, exercise_key, answers)
    values (owner_id, book_slug, lesson, instance, response)
    on conflict do nothing returning version into saved;
  else
    update public.course_exercise_attempts a set answers = response, version = a.version + 1, updated_at = now()
    where a.user_id = owner_id and a.course_slug = book_slug and a.lesson_id = lesson and a.exercise_key = instance
      and a.version = expected and a.answers is distinct from response
    returning version into saved;
  end if;
  if found then return jsonb_build_object('status', 'saved', 'version', saved); end if;
  select a.* into previous from public.course_exercise_attempts a where a.user_id = owner_id
    and a.course_slug = book_slug and a.lesson_id = lesson and a.exercise_key = instance;
  -- A response lost after commit can be retried without creating a new version.
  if found and previous.answers = response then return jsonb_build_object('status', 'saved', 'version', previous.version); end if;
  return jsonb_build_object('status', 'conflict');
end;
$$;

revoke all on function public.save_course_exercise(text, uuid, text, integer, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_course_exercise(text, uuid, text, integer, integer, jsonb) to authenticated;

create schema if not exists course_exercise_private;
revoke all on schema course_exercise_private from public, anon;
grant usage on schema course_exercise_private to authenticated;
do $$
begin
  if to_regprocedure('course_exercise_private.export_personal_activity()') is null then
    alter function public.export_personal_activity() set schema course_exercise_private;
    alter function public.delete_personal_activity() set schema course_exercise_private;
  end if;
end;
$$;

create or replace function public.export_personal_activity()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select course_exercise_private.export_personal_activity() || jsonb_build_object('courseExerciseAttempts',
    coalesce((select jsonb_agg(to_jsonb(a) - 'user_id' order by a.updated_at, a.lesson_id, a.exercise_key)
      from public.course_exercise_attempts a where a.user_id = (select auth.uid())), '[]'::jsonb));
$$;

create or replace function public.delete_personal_activity()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform course_exercise_private.delete_personal_activity();
  delete from public.course_exercise_attempts where user_id = (select auth.uid());
end;
$$;
revoke all on function public.export_personal_activity(), public.delete_personal_activity() from public, anon, authenticated;
grant execute on function public.export_personal_activity(), public.delete_personal_activity() to authenticated;

commit;
