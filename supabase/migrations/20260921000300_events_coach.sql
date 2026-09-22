-- Extend the events.name CHECK vocabulary with the four interview-coach events
-- that leave no other trace (mic denied, voice fell back to text, feedback
-- dwell, retry prompted). Sessions and turns are domain rows in coach_sessions
-- and coach_turns and are deliberately NOT events. Drop and recreate the whole
-- constraint with the full list, mirroring src/lib/analytics/events.ts, which
-- stays the source of truth.

alter table public.events drop constraint events_name_known;

alter table public.events add constraint events_name_known check (
  name = any (array[
    'session_started', 'signed_up', 'signed_in', 'signed_out',
    'onboarding_step_viewed', 'onboarding_step_completed', 'onboarding_completed',
    'resume_uploaded', 'resume_parse_failed', 'resume_profile_edited',
    'feed_viewed', 'feed_filtered', 'feed_paged', 'card_opened',
    'card_closed_without_decision', 'job_url_opened', 'feed_refreshed',
    'studio_viewed',
    'home_viewed', 'home_queue_started', 'needs_you_item_actioned',
    'tracker_viewed', 'network_viewed', 'settings_viewed',
    'coach_mic_denied', 'coach_voice_fallback_to_text', 'coach_feedback_viewed',
    'coach_retry_prompted'
  ]::text[])
);
