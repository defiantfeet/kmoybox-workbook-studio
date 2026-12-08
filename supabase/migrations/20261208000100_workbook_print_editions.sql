create table public.workbook_print_editions (
  workbook_slug text primary key references public.engine_workbooks(slug) on delete cascade,
  pdf_base64 text not null
);
alter table public.workbook_print_editions enable row level security;
revoke all on public.workbook_print_editions from public, anon, authenticated;
grant select on public.workbook_print_editions to authenticated;
create policy printable_workbook_owner_access on public.workbook_print_editions for select to authenticated
  using (public.engine_is_published(workbook_slug) and public.engine_can_read_workbook(workbook_slug));
