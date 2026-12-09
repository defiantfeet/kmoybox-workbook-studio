-- Restore the previous application before running this rollback.
-- Keep saved drafts, covers, scheduled snapshots, statistics inputs, and access
-- gates for unpublished and archived courses. Reapplying resumes queued releases.
begin;

drop function public.publish_workbook_course(text, jsonb);
drop function public.course_builder_command(text, integer, text, jsonb);
drop function public.sync_course_releases();
drop function public.course_builder_stats(text);
drop function public.course_builder_price(text);
drop function public.save_course_builder_lesson(text, uuid, integer, jsonb);
drop function course_builder_private.apply_release(text, jsonb);
alter function course_builder_private.publish_workbook_course(text, jsonb) set schema public;
grant execute on function public.publish_workbook_course(text, jsonb) to authenticated;
drop schema course_builder_private;

commit;
