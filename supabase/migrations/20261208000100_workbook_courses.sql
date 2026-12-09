begin;

alter table public.engine_workbooks add column if not exists course jsonb;
alter table public.engine_workbooks add constraint engine_workbooks_course_shape check (
  course is null or coalesce(
    jsonb_typeof(course) = 'object'
    and jsonb_typeof(course->'subtitle') = 'string' and length(btrim(course->>'subtitle')) between 1 and 160
    and jsonb_typeof(course->'collection') = 'string' and length(btrim(course->>'collection')) between 1 and 120
    and jsonb_typeof(course->'volume') = 'string' and length(btrim(course->>'volume')) between 1 and 20
    and jsonb_typeof(course->'durationDays') = 'number' and course->>'durationDays' ~ '^[1-9][0-9]{0,2}$'
    and course->>'difficulty' in ('Beginner', 'Intermediate', 'Advanced'), false)
);

-- A course becomes visible through the existing publication and entitlement checks
-- only once the full outline has been copied into the published table.
create or replace function public.publish_workbook_module(draft_id uuid, expected_version integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare draft public.engine_module_drafts%rowtype;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  select * into draft from public.engine_module_drafts where id = draft_id for update;
  if not found or draft.edit_version <> expected_version then return false; end if;
  if exists (select 1 from public.engine_workbooks where slug = draft.workbook_slug and course is not null) then
    return false;
  end if;
  insert into public.engine_modules (id, workbook_slug, content, revision)
  values (draft.id, draft.workbook_slug, draft.content, draft.edit_version)
  on conflict (id) do update set content = excluded.content, revision = excluded.revision;
  return true;
end;
$$;

create function public.import_workbook_course(book jsonb, lessons jsonb)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare created text;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  if not public.editor_can_create_workbook(book->>'slug') then return false; end if;
  if jsonb_typeof(book->'course') is distinct from 'object'
    or jsonb_typeof(lessons) is distinct from 'array' or jsonb_array_length(lessons) = 0 then
    raise exception 'Course metadata and draft lessons are required' using errcode = '23514';
  end if;
  insert into public.engine_workbooks (slug, title, summary, course)
  values (book->>'slug', book->>'title', book->>'summary', book->'course')
  on conflict (slug) do nothing returning slug into created;
  if not found then return false; end if;

  insert into public.engine_module_drafts (id, workbook_slug, content)
  select lesson.id, created, lesson.content from jsonb_to_recordset(lessons) as lesson(id uuid, content jsonb);
  return true;
end;
$$;

create function public.publish_workbook_course(book_slug text, expected_versions jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare current_versions jsonb;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  perform 1 from public.engine_workbooks where slug = book_slug and course is not null and not sample for update;
  if not found then return false; end if;
  perform 1 from public.engine_module_drafts where workbook_slug = book_slug order by id for update;
  select jsonb_object_agg(id, edit_version) into current_versions
  from public.engine_module_drafts where workbook_slug = book_slug;
  if current_versions is null or current_versions is distinct from expected_versions then return false; end if;

  if exists (
    select 1 from public.engine_module_drafts where workbook_slug = book_slug
    and (jsonb_typeof(content->'courseLesson') is distinct from 'object'
      or jsonb_typeof(content->'chapterOrder') is distinct from 'number'
      or jsonb_typeof(content->'order') is distinct from 'number'
      or coalesce(content->>'chapterOrder', '') !~ '^[1-9][0-9]{0,2}$'
      or coalesce(content->>'order', '') !~ '^[1-9][0-9]{0,2}$'
      or coalesce(btrim(content->>'chapter'), '') = ''
      or coalesce(btrim(content->>'title'), '') = ''
      or coalesce(btrim(content#>>'{courseLesson,objective}'), '') = ''
      or coalesce(btrim(content#>>'{courseLesson,affirmation}'), '') = ''
      or coalesce(content#>>'{courseLesson,growthTool}', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      or jsonb_typeof(content#>'{courseLesson,durationMinutes}') is distinct from 'number'
      or coalesce(content#>>'{courseLesson,durationMinutes}', '') !~ '^([1-9][0-9]?|1[0-7][0-9]|180)$'
      or jsonb_typeof(content->'blocks') is distinct from 'array'
      or not jsonb_path_exists(content, '$.blocks[*] ? (@.kind == "lesson")')
      or not jsonb_path_exists(content, '$.blocks[*] ? (@.kind == "reflection" && @.guided == true)')
      or not jsonb_path_exists(content, '$.blocks[*] ? (@.kind == "reflection" && !(exists (@.guided)))')
      or not jsonb_path_exists(content, '$.blocks[*] ? (@.kind == "goal")'))
  ) or exists (
    select 1 from public.engine_module_drafts where workbook_slug = book_slug
    group by content->>'chapterOrder'
    having count(distinct content->>'chapter') <> 1 or count(distinct content->>'order') <> count(*)
  ) then
    raise exception 'Invalid course outline' using errcode = '23514';
  end if;

  insert into public.engine_modules (id, workbook_slug, content, revision)
  select id, workbook_slug, content, edit_version
  from public.engine_module_drafts where workbook_slug = book_slug order by id
  on conflict (id) do update set content = excluded.content, revision = excluded.revision
  where engine_modules.revision <> excluded.revision;
  return true;
end;
$$;

revoke all on function public.import_workbook_course(jsonb, jsonb), public.publish_workbook_course(text, jsonb) from public, anon, authenticated;
grant execute on function public.import_workbook_course(jsonb, jsonb), public.publish_workbook_course(text, jsonb) to authenticated;

commit;
