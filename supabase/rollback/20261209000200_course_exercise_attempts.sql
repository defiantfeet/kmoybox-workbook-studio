-- Keep private attempts for recovery if the feature is re-enabled.
begin;
drop function public.save_course_exercise(text, uuid, text, integer, integer, jsonb);
-- Keep personal data export and reset functional for retained attempts.
commit;
