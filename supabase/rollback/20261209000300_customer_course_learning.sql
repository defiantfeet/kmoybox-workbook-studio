-- Restore the previous app before running this rollback.
-- Retain enrollment and resume records and their personal export/reset coverage.
begin;
drop function public.record_course_visit(text, uuid, timestamptz);
drop function public.course_overview(text);
drop function public.my_course_progress();
drop function public.save_course_lesson(text, uuid, integer, integer, jsonb, boolean, boolean);
commit;
