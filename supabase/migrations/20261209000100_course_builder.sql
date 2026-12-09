begin;

alter table public.engine_workbooks add column if not exists course_visibility text not null default 'available'
  check (course_visibility in ('available', 'unpublished', 'archived'));

create table if not exists public.course_builder_state (
  slug text primary key references public.engine_workbooks on delete cascade,
  draft jsonb,
  groups jsonb check (groups is null or jsonb_typeof(groups) = 'array'),
  version integer not null default 0,
  release_at timestamptz,
  release jsonb,
  check ((release_at is null) = (release is null))
);
create index if not exists course_builder_due on public.course_builder_state (release_at) where release_at is not null;
create index if not exists course_progress_statistics on public.engine_progress (module_id, revision) include (user_id, completed);
alter table public.course_builder_state enable row level security;
revoke all on public.course_builder_state from public, anon, authenticated;
grant select (slug, draft, groups, version, release_at) on public.course_builder_state to authenticated;
drop policy if exists course_builder_editor on public.course_builder_state;
create policy course_builder_editor on public.course_builder_state for select to authenticated
  using (exists (select 1 from public.workbook_editor_accounts));

create table if not exists public.course_covers (
  id uuid primary key default gen_random_uuid(),
  workbook_slug text not null references public.engine_workbooks on delete cascade,
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp')),
  bytes bytea not null check (octet_length(bytes) between 1 and 524288)
);
alter table public.course_covers enable row level security;
revoke all on public.course_covers from public, anon, authenticated;
grant select on public.course_covers to authenticated;

create or replace function public.engine_is_published(book_slug text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engine_modules m join public.engine_workbooks b on b.slug = m.workbook_slug
    where b.slug = book_slug and not b.sample and (b.course is null or b.course_visibility = 'available')
  );
$$;

create or replace function public.engine_can_read_workbook(book_slug text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engine_workbooks b where b.slug = book_slug and not b.sample
    and (b.course is null or public.engine_is_published(b.slug))
    and (not b.requires_purchase or exists (
      select 1 from public.workbook_purchases p
      where p.workbook_slug = b.slug and p.user_id = (select auth.uid()) and p.status = 'paid'
    ))
  );
$$;

drop policy if exists available_course_cover on public.course_covers;
create policy available_course_cover on public.course_covers for select to authenticated using (
  exists (select 1 from public.workbook_editor_accounts) or (
    public.engine_is_published(workbook_slug) and exists (
      select 1 from public.engine_workbooks b where b.slug = workbook_slug and b.course->>'coverId' = id::text
    )
  )
);

create schema if not exists course_builder_private;
revoke all on schema course_builder_private from public, anon, authenticated;
alter function public.publish_workbook_course(text, jsonb) set schema course_builder_private;
revoke all on function course_builder_private.publish_workbook_course(text, jsonb) from public, anon, authenticated;

create function course_builder_private.apply_release(book_slug text, snapshot jsonb)
returns void language plpgsql set search_path = '' as $$
declare amount integer := coalesce((snapshot#>>'{settings,amount}')::integer, 0);
declare price_id text := snapshot#>>'{settings,stripePriceId}';
begin
  insert into public.engine_modules (id, workbook_slug, content, revision)
  select lesson.id, book_slug, lesson.content, lesson.revision
  from jsonb_to_recordset(snapshot->'lessons') as lesson(id uuid, content jsonb, revision integer)
  on conflict (id) do update set content = excluded.content, revision = excluded.revision
  where engine_modules.revision <> excluded.revision;

  update public.engine_workbooks set course_visibility = 'available',
    title = coalesce(snapshot#>>'{settings,title}', title),
    summary = coalesce(snapshot#>>'{settings,summary}', summary),
    course = coalesce(snapshot#>'{settings,course}', course),
    requires_purchase = case when snapshot->'settings' = 'null'::jsonb then requires_purchase else amount > 0 end
  where slug = book_slug;

  if amount > 0 then
    insert into public.workbook_prices(workbook_slug, stripe_price_id, amount)
    values (book_slug, price_id, amount)
    on conflict (workbook_slug) do update set stripe_price_id = excluded.stripe_price_id, amount = excluded.amount, active = true;
  elsif snapshot->'settings' <> 'null'::jsonb then
    update public.workbook_prices set active = false where workbook_slug = book_slug;
  end if;
end;
$$;

-- Promotion runs on a Studio request at or after the due time. A scheduled
-- snapshot is immutable, so subsequent draft edits stay private.
create function public.sync_course_releases()
returns void language plpgsql security definer set search_path = '' as $$
declare pending record;
begin
  if (select auth.uid()) is null then return; end if;
  if not exists (select 1 from public.course_builder_state where release_at <= now()) then return; end if;
  perform pg_advisory_xact_lock(137031, 9);
  for pending in
    select s.slug, s.release from public.course_builder_state s
    where s.release_at <= now() order by s.slug for update of s
  loop
    begin
      perform course_builder_private.apply_release(pending.slug, pending.release);
      update public.course_builder_state set release = null, release_at = null, version = version + 1 where slug = pending.slug;
    exception when unique_violation or check_violation then
      -- Keep the live version and let the editor cancel or replace the failed release.
      raise log 'Scheduled course release deferred for % (%).', pending.slug, sqlstate;
    end;
  end loop;
end;
$$;

create function public.course_builder_command(book_slug text, expected integer, command text, payload jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare state public.course_builder_state%rowtype;
declare book public.engine_workbooks%rowtype;
declare snapshot jsonb;
declare versions jsonb;
declare settings jsonb;
declare new_slug text;
declare image_id uuid;
declare scheduled_at timestamptz;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;

  if command in ('publish', 'schedule') then perform pg_advisory_xact_lock(137031, 9); end if;
  select * into book from public.engine_workbooks where slug = book_slug and course is not null and not sample;
  if not found then return false; end if;
  insert into public.course_builder_state(slug) values (book_slug) on conflict do nothing;
  select * into state from public.course_builder_state where slug = book_slug for update;
  if state.version <> expected then return false; end if;
  select * into book from public.engine_workbooks where slug = book_slug for update;
  settings := coalesce(state.draft, jsonb_build_object('title', book.title, 'summary', book.summary, 'course', book.course,
    'amount', coalesce((select p.amount from public.workbook_prices p where p.workbook_slug = book_slug and p.active and book.requires_purchase), 0),
    'stripePriceId', (select p.stripe_price_id from public.workbook_prices p where p.workbook_slug = book_slug and p.active and book.requires_purchase)));

  if book.course_visibility = 'archived' and command not in ('restore', 'duplicate') then return false; end if;
  if command = 'restore' and book.course_visibility <> 'archived' then return false; end if;

  if command = 'settings' then
    settings := payload - 'image' - 'mime';
    settings := jsonb_set(settings, '{course}', (settings->'course') - 'coverId');
    if state.draft#>>'{course,coverId}' is not null or book.course->>'coverId' is not null then
      settings := jsonb_set(settings, '{course,coverId}', to_jsonb(coalesce(state.draft#>>'{course,coverId}', book.course->>'coverId')));
    end if;
    if payload->>'image' is not null then
      insert into public.course_covers(workbook_slug, mime, bytes)
      values (book_slug, payload->>'mime', decode(payload->>'image', 'base64')) returning id into image_id;
      settings := jsonb_set(settings, '{course,coverId}', to_jsonb(image_id));
    end if;
    if not coalesce(length(btrim(settings->>'title')) between 1 and 120, false)
      or not coalesce(length(btrim(settings->>'summary')) between 1 and 500, false)
      or jsonb_typeof(settings->'course') is distinct from 'object'
      or not coalesce(length(btrim(settings#>>'{course,subtitle}')) between 1 and 160, false)
      or not coalesce(length(btrim(settings#>>'{course,collection}')) between 1 and 120, false)
      or not coalesce(length(btrim(settings#>>'{course,volume}')) between 1 and 20, false)
      or not coalesce(settings#>>'{course,durationDays}' ~ '^[1-9][0-9]{0,2}$', false)
      or jsonb_typeof(settings#>'{course,durationDays}') is distinct from 'number'
      or not coalesce(settings#>>'{course,difficulty}' in ('Beginner', 'Intermediate', 'Advanced'), false)
      or not coalesce(settings->>'amount' ~ '^(0|[1-9][0-9]{0,7})$', false)
      or ((settings->>'amount')::integer > 0 and ((settings->>'amount')::integer < 50
        or not coalesce(settings->>'stripePriceId' ~ '^price_[a-zA-Z0-9_]+$', false))) then
      raise exception 'Invalid course settings' using errcode = '23514';
    end if;
    update public.course_builder_state set draft = settings where slug = book_slug;
  elsif command = 'duplicate' then
    new_slug := payload->>'slug';
    if not public.editor_can_create_workbook(new_slug) then return false; end if;
    insert into public.engine_workbooks(slug, title, summary, course)
    values (new_slug, left(settings->>'title', 115) || ' copy', settings->>'summary', (settings->'course') - 'coverId')
    on conflict do nothing;
    if not found then return false; end if;
    if settings#>>'{course,coverId}' is not null then
      insert into public.course_covers(workbook_slug, mime, bytes)
      select new_slug, mime, bytes from public.course_covers where id::text = settings#>>'{course,coverId}' and workbook_slug = book_slug
      returning id into image_id;
      if image_id is not null then
        update public.engine_workbooks set course = jsonb_set(course, '{coverId}', to_jsonb(image_id)) where slug = new_slug;
      end if;
    end if;
    insert into public.engine_module_drafts(workbook_slug, content)
    select new_slug, content from public.engine_module_drafts where workbook_slug = book_slug;
    insert into public.course_builder_state(slug, groups, draft)
    select new_slug, state.groups, case when (settings->>'amount')::integer > 0 then
      jsonb_build_object('title', b.title, 'summary', b.summary, 'course', b.course, 'amount', settings->'amount', 'stripePriceId', null)
      end from public.engine_workbooks b where b.slug = new_slug;
    return true;
  elsif command in ('unpublish', 'archive', 'restore') then
    update public.engine_workbooks set course_visibility = case when command = 'archive' then 'archived' else 'unpublished' end where slug = book_slug;
    update public.course_builder_state set release = null, release_at = null where slug = book_slug;
  elsif command = 'cancel' then
    update public.course_builder_state set release = null, release_at = null where slug = book_slug;
  elsif command in ('outline', 'publish', 'schedule') then
    if book.course_visibility = 'archived' then return false; end if;
    perform 1 from public.engine_module_drafts where workbook_slug = book_slug order by id for update;
    select coalesce(jsonb_object_agg(id, edit_version), '{}'::jsonb) into versions
      from public.engine_module_drafts where workbook_slug = book_slug;
    if versions is distinct from payload->'versions' then return false; end if;
    if command = 'outline' then
      if jsonb_typeof(payload->'groups') is distinct from 'array' or jsonb_typeof(payload->'patches') is distinct from 'array' then
        return false;
      end if;
      if exists (select 1 from jsonb_array_elements(payload->'groups') g where
        not coalesce(g->>'order' ~ '^[1-9][0-9]{0,2}$', false) or jsonb_typeof(g->'order') is distinct from 'number'
        or not coalesce(length(btrim(g->>'title')) between 1 and 120, false)
        or not coalesce(length(g->>'id') between 1 and 36, false))
        or exists (select 1 from jsonb_array_elements(payload->'groups') g group by g->'order' having count(*) > 1)
        or exists (select 1 from jsonb_array_elements(payload->'groups') g group by g->>'id' having count(*) > 1) then
        return false;
      end if;
      update public.engine_module_drafts d set content = patch.content, edit_version = d.edit_version + 1
      from jsonb_to_recordset(payload->'patches') as patch(id uuid, content jsonb)
      where d.workbook_slug = book_slug and d.id = patch.id and d.content is distinct from patch.content
        and d.content - array['chapter', 'chapterOrder', 'order'] = patch.content - array['chapter', 'chapterOrder', 'order'];
      update public.course_builder_state set groups = payload->'groups' where slug = book_slug;
    else
      if versions = '{}'::jsonb then return false; end if;
      if state.groups is not null and exists (
        select 1 from jsonb_array_elements(state.groups) g
        where not exists (select 1 from public.engine_module_drafts d where d.workbook_slug = book_slug
          and d.content->'chapterOrder' = g->'order' and d.content->>'chapter' = g->>'title')
      ) then return false; end if;

      -- Run the existing course publication validator in a subtransaction.
      -- The scheduled path rolls back its provisional writes before shelving the snapshot.
      if command = 'schedule' then
        scheduled_at := (payload->>'at')::timestamptz;
        if scheduled_at is null or scheduled_at <= now() then return false; end if;
        begin
          if not course_builder_private.publish_workbook_course(book_slug, versions) then return false; end if;
          raise exception using errcode = 'CB001', message = 'Validated scheduled snapshot';
        exception when sqlstate 'CB001' then null;
        end;
      elsif not course_builder_private.publish_workbook_course(book_slug, versions) then
        return false;
      end if;

      select jsonb_build_object('settings', state.draft, 'lessons',
        jsonb_agg(jsonb_build_object('id', id, 'content', content, 'revision', edit_version) order by id))
        into snapshot from public.engine_module_drafts where workbook_slug = book_slug;

      if state.draft is not null and (state.draft->>'amount')::integer > 0 then
        -- Reserve the Stripe price for this course even while its draft is private.
        -- An active price is changed only when the release becomes live.
        if exists (select 1 from public.workbook_prices p where p.workbook_slug <> book_slug and p.stripe_price_id = settings->>'stripePriceId')
          or exists (select 1 from public.course_builder_state s where s.slug <> book_slug
            and s.release#>>'{settings,stripePriceId}' = settings->>'stripePriceId') then
          raise exception 'Stripe price already in use' using errcode = '23505';
        end if;
      end if;
      if command = 'schedule' then
        update public.course_builder_state set release = snapshot, release_at = scheduled_at where slug = book_slug;
      else
        perform course_builder_private.apply_release(book_slug, snapshot);
        update public.course_builder_state set release = null, release_at = null where slug = book_slug;
      end if;
    end if;
  else
    return false;
  end if;
  update public.course_builder_state set version = version + 1 where slug = book_slug;
  return true;
end;
$$;

create function public.save_course_builder_lesson(book_slug text, lesson_id uuid, expected integer, lesson jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare groups jsonb;
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  insert into public.course_builder_state(slug)
  select slug from public.engine_workbooks where slug = book_slug and course is not null and not sample
  on conflict do nothing;
  select s.groups into groups from public.course_builder_state s where s.slug = book_slug for update;
  perform 1 from public.engine_workbooks where slug = book_slug and course is not null and not sample
    and course_visibility <> 'archived' for update;
  if not found or jsonb_typeof(lesson->'courseLesson') is distinct from 'object' then return false; end if;
  if groups is not null and not exists (select 1 from jsonb_array_elements(groups) g
    where g->'order' = lesson->'chapterOrder' and g->>'title' = lesson->>'chapter') then return false; end if;
  if expected = 0 then
    insert into public.engine_module_drafts(id, workbook_slug, content) values (lesson_id, book_slug, lesson)
    on conflict do nothing;
  else
    update public.engine_module_drafts set content = lesson, edit_version = expected + 1
    where id = lesson_id and workbook_slug = book_slug and edit_version = expected;
  end if;
  return found;
end;
$$;

create function public.course_builder_stats(book_slug text)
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
  )
  select jsonb_build_object('enrolled', (select count(*) from enrolled),
    'completed', (select count(*) from activity where done = (select count(*) from lessons)))
    into result;
  return result;
end;
$$;

create function public.course_builder_price(book_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id = (select auth.uid())) then
    raise exception 'Workbook editor access required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('amount', p.amount, 'stripePriceId', p.stripe_price_id)
    from public.workbook_prices p join public.engine_workbooks b on b.slug = p.workbook_slug
    where p.workbook_slug = book_slug and p.active and b.requires_purchase and b.course is not null
  );
end;
$$;

-- Keep the original entry point for existing editor callers.
create function public.publish_workbook_course(book_slug text, expected_versions jsonb)
returns boolean language sql security invoker set search_path = '' as $$
  select public.course_builder_command(book_slug,
    coalesce((select version from public.course_builder_state where slug = book_slug), 0),
    'publish', jsonb_build_object('versions', expected_versions));
$$;

revoke all on all functions in schema course_builder_private from public, anon, authenticated;
revoke all on function public.course_builder_command(text, integer, text, jsonb), public.course_builder_stats(text),
  public.sync_course_releases(), public.save_course_builder_lesson(text, uuid, integer, jsonb), public.course_builder_price(text), public.publish_workbook_course(text, jsonb) from public, anon, authenticated;
grant execute on function public.course_builder_command(text, integer, text, jsonb), public.course_builder_stats(text),
  public.sync_course_releases(), public.save_course_builder_lesson(text, uuid, integer, jsonb), public.course_builder_price(text), public.publish_workbook_course(text, jsonb) to authenticated;

commit;
