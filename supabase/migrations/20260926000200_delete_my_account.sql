-- Delete my account (extension build plan, Step 4.2: the privacy policy
-- points here for deleting your data).
--
-- Called by the signed-in user through Settings → Account, which first
-- removes their résumé files from Storage (Storage objects can't be deleted
-- from SQL). This function then:
--
-- 1. Deletes the jobs only this user captured with the browser extension.
--    Captures are private rows in the shared `jobs` table (migration
--    captured_jobs_private) with no user column, so the cascade below wouldn't
--    reach them; left behind they'd be page content nobody can see or remove.
--    A capture another user also has in their feed is kept.
-- 2. Deletes the auth user. Every user-owned table references auth.users
--    ON DELETE CASCADE (checked 2026-09-24: profiles, resumes, job_sources,
--    job_matches, decisions, scoring_weights, llm_usage, applications,
--    application_events, contacts, contact_interactions, events, documents,
--    coach_sessions, coach_turns, coach_stories, entitlement_usage,
--    extension_tokens, extension_rate_limits, user_plans,
--    application_profiles), so this removes all of it, including this user's
--    decisions. The append-only rule on `decisions` governs the app's own
--    writes; erasing an account on request is the one deletion it allows, and
--    learning is per user, so no one else's model loses anything.
--
-- SECURITY DEFINER so it can delete from auth.users; it only ever acts on
-- auth.uid(), so a user can delete no one but themselves. Granted to
-- authenticated only.

create or replace function public.delete_my_account()
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  delete from public.jobs j
   where j.source_type = 'extension'
     and exists (select 1 from public.job_matches m where m.job_id = j.id and m.user_id = uid)
     and not exists (select 1 from public.job_matches m where m.job_id = j.id and m.user_id <> uid);

  delete from auth.users where id = uid;
end;
$function$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
