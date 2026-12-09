begin;
drop function if exists public.public_course_academics(text);
drop function if exists public.update_course_academics(text,jsonb);
drop policy if exists academic_library_editors on public.academic_reference_library;
revoke all on public.academic_reference_library from public, anon, authenticated;
-- Retain the reference library and lesson snapshots for reactivation.
commit;
