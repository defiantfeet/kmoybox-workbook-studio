-- Run after restoring the previous application version.
-- Retain the inert metadata column, drafts, published lessons, and private progress.
begin;

drop function public.import_workbook_course(jsonb, jsonb);
drop function public.publish_workbook_course(text, jsonb);
alter table public.engine_workbooks drop constraint engine_workbooks_course_shape;

create or replace function public.publish_workbook_module(draft_id uuid, expected_version integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare draft public.engine_module_drafts%rowtype;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  select * into draft from public.engine_module_drafts where id = draft_id for update;
  if not found or draft.edit_version <> expected_version then return false; end if;
  insert into public.engine_modules (id, workbook_slug, content, revision)
  values (draft.id, draft.workbook_slug, draft.content, draft.edit_version)
  on conflict (id) do update set content = excluded.content, revision = excluded.revision;
  return true;
end;
$$;

commit;
