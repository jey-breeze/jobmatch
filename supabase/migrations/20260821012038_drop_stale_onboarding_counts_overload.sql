-- Adding p_seniority created a second function rather than replacing the
-- first: `create or replace` matches on the full argument list, so the 7-arg
-- version survived alongside the 8-arg one. Two overloads whose leading
-- parameters are identical are ambiguous the moment a caller omits the
-- trailing defaults, which is exactly how PostgREST invokes an RPC — it sends
-- only the keys it was given.
drop function if exists public.onboarding_counts(
  text[], text[], text[], text[], integer, boolean, integer
);
