-- Restate the changes that were made to the live database by hand, so that a
-- database built from these migrations matches the live one.
--
-- Found by the rebuild test in docs/MIGRATIONS.md: a fresh Supabase branch
-- replays the recorded history, and its schema is compared with live, object
-- by object. Everything below was a difference. On live every statement is a
-- no-op except the two revokes marked as a fix.

set local lock_timeout = '10s';

-- 1. application_events.changed_at became clock_timestamp() by hand. now() is
--    transaction time, so two stage changes in one transaction would share a
--    timestamp and "the newest event" would be ambiguous.
alter table public.application_events
  alter column changed_at set default clock_timestamp();

-- 2. The stored search vector (20260821200633_jobs_search_doc) was removed by
--    hand once nothing read it, along with the redundant jobs_open_idx that
--    jobs_open_posted_idx already covers.
drop trigger if exists jobs_search_doc on public.jobs;
drop function if exists public.jobs_search_doc_refresh();
drop index if exists public.jobs_search_doc_idx;
alter table public.jobs drop column if exists search_doc;
drop index if exists public.jobs_open_idx;

-- 3. Grants. The live project predates Supabase's change to default
--    privileges: back then every new table, view, sequence and function in
--    public was granted to anon, authenticated and service_role automatically,
--    and row-level security did the protecting. A project created today grants
--    nothing, so the tables these migrations create would be unreachable from
--    the app and the ingest worker. This states the live grants explicitly.
grant all on table
  public.agency_block_list,
  public.application_events,
  public.application_profiles,
  public.applications,
  public.coach_sessions,
  public.coach_stories,
  public.coach_turns,
  public.companies,
  public.contact_interactions,
  public.contacts,
  public.decisions,
  public.documents,
  public.entitlement_usage,
  public.events,
  public.extension_rate_limits,
  public.extension_tokens,
  public.job_feed,
  public.job_matches,
  public.job_sources,
  public.jobs,
  public.llm_usage,
  public.profiles,
  public.resumes,
  public.scoring_weights
  to anon, authenticated, service_role;

-- Written only by the ingest worker.
grant all on table public.board_candidates to service_role;

-- Read-only to users; plans are granted by an operator.
grant all on table public.user_plans to service_role;
grant select, references, trigger, truncate, maintain on table public.user_plans to anon, authenticated;

grant usage, select, update on sequence public.events_id_seq to anon, authenticated, service_role;

grant execute on function private.is_admin() to authenticated, service_role;
grant execute on function public.claim_entitlement(uuid, text, text, integer, integer) to authenticated, service_role;
grant execute on function public.claim_llm_calls(uuid, integer, integer) to authenticated, service_role;
grant execute on function public.close_board_gone(uuid, boolean, integer) to service_role;
grant execute on function public.close_board_unlisted(uuid, text[], boolean, integer) to service_role;
grant execute on function public.delete_expired_events(integer) to service_role;
grant execute on function public.delete_my_account() to authenticated, service_role;
grant execute on function public.documents_touch_updated_at() to public, anon, authenticated, service_role;
grant execute on function public.enforce_is_admin_immutable() to public, anon, authenticated, service_role;
grant execute on function public.handle_new_user() to service_role;
grant execute on function public.hit_extension_rate_limit(uuid, text, integer, integer) to service_role;
grant execute on function public.ingest_jobs(jsonb) to service_role;
grant execute on function public.log_application_stage_event() to public, anon, authenticated, service_role;
grant execute on function public.onboarding_counts(text[], text[], text[], text[], integer, boolean, integer, text[]) to public, anon, authenticated, service_role;
grant execute on function public.queue_board_candidate(public.ats_platform, text) to service_role;
grant execute on function public.reconcile_open_jobs(integer) to service_role;
grant execute on function public.reconcile_open_jobs_batch(integer, integer) to service_role;
grant execute on function public.reconcile_unowned_jobs_batch(integer, integer, public.job_source_type[]) to service_role;
grant execute on function public.touch_jobs(text[], uuid) to service_role;
grant execute on function public.touch_updated_at() to service_role;
grant execute on function public.unscored_jobs_for_user(uuid, text[], integer) to service_role;

-- 4. claim_entitlement's anon revoke, run by hand after
--    20260922213447_entitlements. For a signed-out caller auth.uid() is null
--    and the self-claim guard is skipped, so anon must not reach it.
revoke execute on function public.claim_entitlement(uuid, text, text, integer, integer) from anon;

-- 5. Fix. These two are SECURITY DEFINER and meant for the service role only,
--    but their migrations revoked from public alone, and the old default
--    privileges had granted anon and authenticated directly. So anyone with
--    the public anon key could call them through the API: delete analytics
--    events, or close every open job with reconcile_open_jobs_batch(0, n).
--    Only the ingest cron and runner call them, with the service role.
revoke execute on function public.delete_expired_events(integer) from public, anon, authenticated;
revoke execute on function public.reconcile_open_jobs_batch(integer, integer) from public, anon, authenticated;

notify pgrst, 'reload schema';
