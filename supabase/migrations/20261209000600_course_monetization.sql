begin;

create table if not exists public.course_commerce (
  slug text primary key references public.engine_workbooks on delete cascade,
  paid boolean not null default true,
  free_lessons uuid[] not null default '{}',
  regular_amount integer not null check (regular_amount between 50 and 99999999),
  regular_price text check (regular_price ~ '^price_[a-zA-Z0-9_]+$'),
  promo_amount integer check (promo_amount between 50 and regular_amount - 1),
  promo_price text check (promo_price ~ '^price_[a-zA-Z0-9_]+$'),
  promo_start timestamptz,
  promo_end timestamptz,
  public_landing boolean not null default true,
  introduction text not null default '' check (length(introduction) <= 3000),
  conversion_heading text not null default '' check (length(conversion_heading) <= 180),
  conversion_body text not null default '' check (length(conversion_body) <= 3000),
  purchase_button text not null default '' check (length(purchase_button) <= 100),
  check ((promo_start is null and promo_end is null) or (promo_amount is not null and promo_start is not null and promo_end is not null and promo_start < promo_end)),
  check (cardinality(free_lessons) <= 500)
);
alter table public.course_commerce enable row level security;
revoke all on public.course_commerce from public, anon, authenticated;
grant select, insert, update on public.course_commerce to authenticated;
drop policy if exists course_commerce_editor on public.course_commerce;
create policy course_commerce_editor on public.course_commerce to authenticated
  using (exists (select 1 from public.workbook_editor_accounts))
  with check (exists (select 1 from public.workbook_editor_accounts)
    and exists (select 1 from public.engine_workbooks b where b.slug = course_commerce.slug and b.course is not null));

create or replace view course_progress_private.course_offer as
select c.*, case when now() >= promo_start and now() < promo_end then promo_amount else regular_amount end as current_amount,
  case when now() >= promo_start and now() < promo_end then promo_price else regular_price end as current_price
from public.course_commerce c;

create function public.engine_has_course_preview(book_slug text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and public.engine_is_published(book_slug)
    and exists (select 1 from public.course_commerce c join public.engine_modules m on m.workbook_slug = c.slug
      where c.slug = book_slug and m.id = any(c.free_lessons));
$$;

create function public.engine_can_read_lesson(book_slug text, lesson uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    public.engine_can_read_workbook(book_slug) or (
      public.engine_is_published(book_slug) and exists (
        select 1 from public.course_commerce c join public.engine_modules m on m.workbook_slug = c.slug
        where c.slug = book_slug and m.id = lesson and m.id = any(c.free_lessons)
      )));
$$;
revoke all on function public.engine_has_course_preview(text), public.engine_can_read_lesson(text,uuid) from public, anon;
grant execute on function public.engine_has_course_preview(text), public.engine_can_read_lesson(text,uuid) to authenticated;

drop policy engine_modules_read on public.engine_modules;
create policy engine_modules_read on public.engine_modules for select to authenticated
  using (public.engine_can_read_lesson(workbook_slug,id) or exists (select 1 from public.workbook_editor_accounts));

drop policy engine_progress_create on public.engine_progress;
create policy engine_progress_create on public.engine_progress for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.engine_modules m where m.id = module_id and public.engine_can_read_lesson(m.workbook_slug,m.id)
  )
);
drop policy engine_progress_update on public.engine_progress;
create policy engine_progress_update on public.engine_progress for update to authenticated using (user_id = (select auth.uid())) with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.engine_modules m where m.id = module_id and public.engine_can_read_lesson(m.workbook_slug,m.id)
  )
);

create function public.course_public_offer(book_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('slug', b.slug, 'title', b.title, 'summary', b.summary, 'course',
    (select jsonb_object_agg(key,value) from jsonb_each(b.course) where key in
      ('category','coverId','subtitle','collection','volume','durationDays','difficulty')),
    'publicLanding', c.public_landing, 'introduction', c.introduction, 'paid', c.paid, 'regularAmount', c.regular_amount,
    'amount', c.current_amount, 'purchasable', c.current_price is not null, 'conversionHeading', c.conversion_heading,
    'conversionBody', c.conversion_body, 'purchaseButton', c.purchase_button,
    'fullAccess', (select auth.uid()) is not null and public.engine_can_read_workbook(b.slug),
    'lessons', (select jsonb_agg(jsonb_build_object(
       'id', m.id, 'chapter', m.content->>'chapter', 'chapter_order', (m.content->>'chapterOrder')::integer,
       'lesson_order', (m.content->>'order')::integer, 'title', m.content->>'title',
       'objective', m.content#>>'{courseLesson,objective}', 'minutes', m.content#>>'{courseLesson,durationMinutes}',
       'required', (m.content#>'{courseLesson,required}') is distinct from 'false'::jsonb,
       'free', not c.paid or m.id = any(c.free_lessons))
       order by (m.content->>'chapterOrder')::integer, (m.content->>'order')::integer, m.id)
      from public.engine_modules m where m.workbook_slug = b.slug))
  from public.engine_workbooks b join course_progress_private.course_offer c on c.slug = b.slug
  where b.slug = book_slug and b.course is not null and public.engine_is_published(book_slug)
    and (c.public_landing or (select auth.uid()) is not null);
$$;
revoke all on function public.course_public_offer(text) from public;
grant execute on function public.course_public_offer(text) to anon, authenticated;

-- Cover IDs for public courses can only resolve to the cover selected on the published course.
create function public.public_course_cover(cover_id uuid)
returns table(mime text, bytes bytea) language sql stable security definer set search_path = '' as $$
  select i.mime, i.bytes from public.course_covers i join public.engine_workbooks b on b.slug = i.workbook_slug
    join public.course_commerce c on c.slug = b.slug
  where i.id = cover_id and c.public_landing and b.course->>'coverId' = i.id::text and public.engine_is_published(b.slug);
$$;
revoke all on function public.public_course_cover(uuid) from public;
grant execute on function public.public_course_cover(uuid) to anon, authenticated;

alter table public.course_learning add column if not exists preview_enrolled boolean not null default false;
create function course_progress_private.capture_preview_enrollment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.user_id = auth.uid() then
    new.preview_enrolled := public.engine_has_course_preview(new.course_slug)
      and not public.engine_can_read_workbook(new.course_slug);
  end if;
  return new;
end;
$$;
create trigger capture_preview_enrollment before insert on public.course_learning
for each row execute function course_progress_private.capture_preview_enrollment();

create table if not exists public.course_conversion_counts (
  slug text references public.engine_workbooks on delete cascade,
  day date not null default current_date,
  kind text check (kind in ('landing_view','assessment_start','free_lesson_start','upgrade_click','checkout_start')),
  count bigint not null default 1,
  primary key (slug,day,kind)
);
alter table public.course_conversion_counts enable row level security;
revoke all on public.course_conversion_counts from public, anon, authenticated;
create function public.count_course_conversion(book_slug text, event_kind text)
returns void language sql security definer set search_path = '' as $$
  insert into public.course_conversion_counts(slug,kind)
  select b.slug,event_kind from public.engine_workbooks b join public.course_commerce c on c.slug=b.slug
  where b.slug=book_slug and public.engine_is_published(book_slug)
    and ((event_kind='landing_view' and (c.public_landing or auth.uid() is not null))
      or (auth.uid() is not null and event_kind in ('assessment_start','free_lesson_start','upgrade_click','checkout_start')))
  on conflict(slug,day,kind) do update set count=course_conversion_counts.count+1;
$$;
revoke all on function public.count_course_conversion(text,text) from public;
grant execute on function public.count_course_conversion(text,text) to anon, authenticated;

create function public.course_conversion_report(book_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workbook_editor_accounts where user_id=auth.uid()) then
    raise exception 'Workbook editor access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'events', coalesce((select jsonb_object_agg(kind,total) from (
      select kind,sum(count) total from public.course_conversion_counts where slug=book_slug group by kind
    ) events),'{}'::jsonb),
    'registrations',(select count(*) from public.course_learning where course_slug=book_slug and preview_enrolled),
    'freeCompletions',(select count(distinct p.user_id) from public.engine_progress p join public.engine_modules m on m.id=p.module_id
      join public.course_commerce c on c.slug=m.workbook_slug and m.id=any(c.free_lessons)
      join public.course_learning l on l.course_slug=c.slug and l.user_id=p.user_id and l.preview_enrolled
      where c.slug=book_slug and p.completed and p.revision=m.revision),
    'assessments',(select count(distinct a.user_id) from public.course_assessment_attempts a
      join public.course_commerce c on c.slug=a.course_slug and a.lesson_id=any(c.free_lessons) where c.slug=book_slug
      and (c.slug <> 'beyond-the-box' or a.exercise_key='custom:b7b00101-62d9-46ba-a8fd-000000000001')),
    'upgrades',(select count(distinct p.user_id) from public.workbook_purchases p join public.course_learning l
      on l.course_slug=p.workbook_slug and l.user_id=p.user_id and l.preview_enrolled where p.workbook_slug=book_slug and p.status='paid'),
    'purchases',(select count(*) from public.workbook_purchases where workbook_slug=book_slug and status in ('paid','refunded')),
    'paidCustomers',(select count(distinct user_id) from public.workbook_purchases where workbook_slug=book_slug and status='paid'),
    'paidCompletions',(select count(*) from public.course_learning l where l.course_slug=book_slug and l.completed_at is not null
      and exists (select 1 from public.workbook_purchases p where p.workbook_slug=l.course_slug and p.user_id=l.user_id and p.status='paid')),
    'revenue',(select coalesce(sum(amount-refunded_amount),0) from public.workbook_purchases where workbook_slug=book_slug and status in ('paid','refunded'))
  );
end;
$$;
revoke all on function public.course_conversion_report(text) from public, anon;
grant execute on function public.course_conversion_report(text) to authenticated;
create or replace function public.engine_can_read_workbook(book_slug text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.engine_workbooks b where b.slug = book_slug and not b.sample
    and (b.course is null or public.engine_is_published(b.slug))
    and (not coalesce((select c.paid from public.course_commerce c where c.slug=b.slug),b.requires_purchase) or exists (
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
  if not found or not public.engine_can_read_lesson(book_slug,lesson) then return jsonb_build_object('status', 'unavailable'); end if;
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
  if not found or not public.engine_can_read_lesson(book_slug,lesson) or (
      instance in ('custom:b7b00101-62d9-46ba-a8fd-000000000002','custom:b7b00101-62d9-46ba-a8fd-000000000003',
        'custom:b7b00101-62d9-46ba-a8fd-000000000004','custom:b7b00101-62d9-46ba-a8fd-000000000005')
      and not public.engine_can_read_workbook(book_slug)
    ) then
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
  if owner_id is null or not (public.engine_can_read_workbook(book_slug) or public.engine_has_course_preview(book_slug)) or not exists (
    select 1 from public.engine_workbooks b where b.slug = book_slug and b.course is not null
  ) then return false; end if;
  if lesson is not null and (not public.engine_can_read_lesson(book_slug,lesson) or not exists (select 1 from public.engine_modules m where m.id = lesson and m.workbook_slug = book_slug)) then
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
  where public.engine_is_published(b.slug) and (public.engine_can_read_workbook(b.slug) or public.engine_has_course_preview(b.slug))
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
  select b.title, case when c.slug is not null then c.current_price else pr.stripe_price_id end as stripe_price_id,
    case when c.slug is not null then c.current_amount else pr.amount end as amount, 'usd'::text as currency into offer
  from public.engine_workbooks b left join public.workbook_prices pr on pr.workbook_slug = b.slug and pr.active
    left join course_progress_private.course_offer c on c.slug=b.slug
  where b.slug=book_slug and public.engine_is_published(b.slug)
    and ((c.paid and c.current_price is not null) or (c.slug is null and b.requires_purchase and pr.stripe_price_id is not null));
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
insert into public.course_commerce(slug, free_lessons, regular_amount, promo_amount, conversion_heading, conversion_body, purchase_button)
select b.slug,array['b7b00100-62d9-46ba-a8fd-000000000000'::uuid],1999,999,
  'You''ve Taken the First Step Beyond the Box.',
  'You''ve started exploring the expectations, roles and beliefs that shape your identity. Continue your journey to discover your personal values, challenge limiting beliefs, strengthen your boundaries and create an intentional vision for your future.',
  'Unlock My Full Journey'
from public.engine_workbooks b where b.slug='beyond-the-box' and b.course is not null and not public.engine_is_published(b.slug)
on conflict do nothing;

create or replace function public.workbook_storefront()
returns table (
  slug text, title text, summary text, sample boolean, requires_purchase boolean,
  unlocked boolean, owned boolean, amount integer, currency text
)
language sql stable security definer set search_path = '' as $$
  select b.slug, b.title, b.summary, b.sample, coalesce(c.paid,b.requires_purchase),
    public.engine_can_read_workbook(b.slug), p.owned,
    case when c.paid then c.current_amount else price.amount end,
    case when c.paid then 'usd' else price.currency end
  from public.engine_workbooks b
  cross join lateral (
    select exists (
      select 1 from public.workbook_purchases p
      where p.workbook_slug = b.slug and p.user_id = (select auth.uid()) and p.status = 'paid'
    ) as owned
  ) p
  left join public.workbook_prices price on price.workbook_slug = b.slug and price.active and b.requires_purchase
  left join course_progress_private.course_offer c on c.slug=b.slug
  where (select auth.uid()) is not null and public.engine_is_published(b.slug)
  order by b.title;
$$;
commit;
