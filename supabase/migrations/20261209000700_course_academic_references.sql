begin;

create table if not exists public.academic_reference_library (
  id text primary key check (id ~ '^[a-z0-9-]{1,64}$'),
  record jsonb not null check (jsonb_typeof(record) = 'object' and record->>'id' = id and octet_length(record::text) <= 32000)
);
create unique index if not exists academic_reference_doi on public.academic_reference_library(lower(record->>'doi'))
  where record->>'doi' is not null;
alter table public.academic_reference_library enable row level security;
revoke all on public.academic_reference_library from public, anon, authenticated;
grant select, insert, update, delete on public.academic_reference_library to authenticated;
drop policy if exists academic_library_editors on public.academic_reference_library;
create policy academic_library_editors on public.academic_reference_library for all to authenticated
  using (exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())))
  with check (exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())));

-- Academic copy is a snapshot in each lesson draft. The current publish and
-- schedule transactions carry that snapshot with the lesson revision.
create or replace function public.update_course_academics(book_slug text, changes jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare patch record;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 500
    or octet_length(changes::text) > 1800000 then return false; end if;

  perform 1 from public.engine_workbooks b where b.slug=book_slug and b.course is not null
    and b.course_visibility <> 'archived' for share;
  if not found then return false; end if;
  for patch in select * from jsonb_to_recordset(changes) as p(id uuid, version integer, foundations jsonb, bibliography jsonb) order by id loop
    perform 1 from public.engine_module_drafts d where d.id=patch.id and d.workbook_slug=book_slug
      and d.edit_version=patch.version and jsonb_typeof(d.content->'courseLesson')='object' for update;
    if not found or (patch.foundations is not null and jsonb_typeof(patch.foundations) <> 'array')
      or (patch.bibliography is not null and jsonb_typeof(patch.bibliography) <> 'array') then return false; end if;
  end loop;
  if (select count(distinct p->>'id') from jsonb_array_elements(changes) p) <> jsonb_array_length(changes) then return false; end if;
  update public.engine_module_drafts d
  set content = jsonb_set(d.content, '{courseLesson}', d.content->'courseLesson'
        || jsonb_strip_nulls(jsonb_build_object('foundations', p.foundations, 'bibliography', p.bibliography))),
      edit_version = d.edit_version + 1
  from jsonb_to_recordset(changes) as p(id uuid, version integer, foundations jsonb, bibliography jsonb)
  where d.id=p.id and d.workbook_slug=book_slug;
  return true;
end;
$$;
revoke all on function public.update_course_academics(text,jsonb) from public, anon;
grant execute on function public.update_course_academics(text,jsonb) to authenticated;

create or replace function public.public_course_academics(book_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', b.title, 'references', coalesce((
    select jsonb_agg(distinct source.item) from public.engine_modules m
    cross join lateral (
      select value as item from jsonb_array_elements(case when jsonb_typeof(m.content#>'{courseLesson,bibliography}') = 'array'
        then m.content#>'{courseLesson,bibliography}' else '[]'::jsonb end)
      union all
      select r.value from jsonb_array_elements(case when jsonb_typeof(m.content#>'{courseLesson,foundations}') = 'array'
        then m.content#>'{courseLesson,foundations}' else '[]'::jsonb end) f
      cross join lateral jsonb_array_elements(case when jsonb_typeof(f.value->'references') = 'array'
        then f.value->'references' else '[]'::jsonb end) r
    ) source
    where m.workbook_slug=b.slug and source.item->>'verifiedOn' is not null
      and source.item->>'verificationSource' is not null and source.item->'reviewRequired' is distinct from 'true'::jsonb
  ),'[]'::jsonb))
  from public.engine_workbooks b where b.slug=book_slug and b.course is not null and public.engine_is_published(b.slug);
$$;
revoke all on function public.public_course_academics(text) from public;
grant execute on function public.public_course_academics(text) to anon, authenticated;

commit;
