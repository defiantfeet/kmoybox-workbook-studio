-- Restore the previous app before rolling back. Keep dates, assessment history,
-- enrollment, owner-only export and delete, and progress recalculation in place.
begin;
drop function if exists public.submit_course_exercise(text, uuid, text, integer, integer, jsonb, uuid);
commit;
