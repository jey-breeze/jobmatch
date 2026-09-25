-- Supabase's security advisor flagged these as callable RPC endpoints:
-- being SECURITY DEFINER in the exposed `public` schema made them reachable at
-- /rest/v1/rpc/<name> by the anon and authenticated roles.
--
-- They are trigger functions, not API surface. PostgreSQL checks EXECUTE on a
-- trigger function at CREATE TRIGGER time rather than at fire time, so revoking
-- it removes the endpoint without affecting signup. Verified after applying:
-- inserting an auth.users row still creates 1 profile, 1 scoring_weights row,
-- and 5 default job_sources.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
