begin;

create function course_progress_private.check_identity_reflection()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.exercise_key = 'custom:b7b00101-62d9-46ba-a8fd-000000000002' and not exists (
    select 1 from public.engine_progress p
    where p.user_id = new.user_id and p.module_id = new.lesson_id and p.revision = new.lesson_revision and p.completed
  ) then
    raise exception 'Complete Day 21 before submitting the final reflection.' using errcode = '23514';
  end if;
  if exists (
    select 1 from generate_series(1, 10) as item(number)
    where (new.answers -> ('statement-' || item.number)) is null
      or jsonb_typeof(new.answers -> ('statement-' || item.number)) <> 'number'
      or new.answers ->> ('statement-' || item.number) not in ('1', '2', '3', '4', '5')
  ) or (select count(*) from jsonb_object_keys(new.answers)) <> 10 then
    raise exception 'Select a response from 1 to 5 for each of the ten statements.' using errcode = '23514';
  end if;
  -- Submission already holds the exercise row lock. Timestamp after that lock to preserve attempt order.
  new.submitted_at := clock_timestamp();
  return new;
end;
$$;

create trigger check_identity_reflection_before_submission
  before insert on public.course_assessment_attempts for each row
  when (new.course_slug = 'beyond-the-box' and new.exercise_key in (
    'custom:b7b00101-62d9-46ba-a8fd-000000000001', 'custom:b7b00101-62d9-46ba-a8fd-000000000002'
  ))
  execute function course_progress_private.check_identity_reflection();

commit;
