begin;
-- Fail closed for newly monetized courses when preview policies are removed.
update public.engine_workbooks b set requires_purchase=true
from public.course_commerce c where c.slug=b.slug and c.paid and not b.requires_purchase;
drop function public.course_conversion_report(text);
drop function public.count_course_conversion(text,text);
drop function public.public_course_cover(uuid);
drop function public.course_public_offer(text);
drop policy engine_modules_read on public.engine_modules;
create policy engine_modules_read on public.engine_modules for select to authenticated
  using (public.engine_can_read_workbook(workbook_slug) or exists (select 1 from public.workbook_editor_accounts));

drop policy engine_progress_create on public.engine_progress;
create policy engine_progress_create on public.engine_progress for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.engine_modules m where m.id = module_id and public.engine_can_read_workbook(m.workbook_slug)
  )
);
drop policy engine_progress_update on public.engine_progress;
create policy engine_progress_update on public.engine_progress for update to authenticated using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.engine_modules m where m.id = module_id and public.engine_can_read_workbook(m.workbook_slug)
  )
);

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
create or replace function public.save_course_lesson(book_slug text, lesson uuid, content_revision integer, expected integer,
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
create or replace function public.record_course_visit(book_slug text, lesson uuid, visited_at timestamptz)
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
create or replace function public.my_course_progress()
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
create or replace function public.reserve_workbook_checkout(owner_id uuid, book_slug text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  offer record;
  purchase public.workbook_purchases%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text || ':' || book_slug, 0));
  select b.title, pr.stripe_price_id, pr.amount, pr.currency into offer
  from public.engine_workbooks b join public.workbook_prices pr on pr.workbook_slug = b.slug
  where b.slug = book_slug and b.requires_purchase and pr.active and public.engine_is_published(b.slug);
  if not found then return null; end if;
  if exists (select 1 from public.workbook_purchases p where p.user_id = owner_id and p.workbook_slug = book_slug and p.status in ('paid', 'revoked')) then
    return null;
  end if;
  select * into purchase from public.workbook_purchases p
  where p.user_id = owner_id and p.workbook_slug = book_slug and p.status = 'pending';
  if found and (purchase.stripe_price_id <> offer.stripe_price_id or purchase.amount <> offer.amount or purchase.currency <> offer.currency) then
    return null;
  end if;
  if not found then
    insert into public.workbook_purchases (user_id, workbook_slug, title, stripe_price_id, amount, currency)
    values (owner_id, book_slug, offer.title, offer.stripe_price_id, offer.amount, offer.currency)
    returning * into purchase;
  end if;
  return to_jsonb(purchase);
end;
$$;
drop function public.engine_can_read_lesson(text,uuid);
drop function public.engine_has_course_preview(text);
drop trigger capture_preview_enrollment on public.course_learning;
drop function course_progress_private.capture_preview_enrollment();
-- Keep settings, analytics and the enrollment marker for reactivation or audit.
create or replace function public.workbook_storefront()
returns table (
  slug text, title text, summary text, sample boolean, requires_purchase boolean,
  unlocked boolean, owned boolean, amount integer, currency text
)
language sql stable security definer set search_path = '' as $$
  select b.slug, b.title, b.summary, b.sample, b.requires_purchase,
    not b.requires_purchase or p.owned, p.owned, price.amount, price.currency
  from public.engine_workbooks b
  cross join lateral (
    select exists (
      select 1 from public.workbook_purchases p
      where p.workbook_slug = b.slug and p.user_id = (select auth.uid()) and p.status = 'paid'
    ) as owned
  ) p
  left join public.workbook_prices price on price.workbook_slug = b.slug and price.active and b.requires_purchase
  where (select auth.uid()) is not null and public.engine_is_published(b.slug)
  order by b.title;
$$;
commit;
