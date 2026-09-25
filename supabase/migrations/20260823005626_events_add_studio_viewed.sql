-- Mirrors src/lib/analytics/events.ts, which added `studio_viewed` — a click
-- into a coming-soon studio tool. The two lists change together by contract.
alter table public.events drop constraint events_name_known;
alter table public.events add constraint events_name_known check (name in (
  'session_started','signed_up','signed_in','signed_out',
  'onboarding_step_viewed','onboarding_step_completed','onboarding_completed',
  'resume_uploaded','resume_parse_failed','resume_profile_edited',
  'feed_viewed','feed_filtered','feed_paged','card_opened',
  'card_closed_without_decision','job_url_opened','feed_refreshed',
  'studio_viewed',
  'home_viewed','home_queue_started','needs_you_item_actioned',
  'tracker_viewed','network_viewed','settings_viewed'
));
