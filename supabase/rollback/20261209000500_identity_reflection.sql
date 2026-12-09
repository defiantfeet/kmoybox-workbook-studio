begin;

drop trigger if exists check_identity_reflection_before_submission on public.course_assessment_attempts;
drop function if exists course_progress_private.check_identity_reflection();

commit;
