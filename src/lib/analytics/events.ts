/**
 * The event vocabulary. This file is the source of truth; the CHECK constraint
 * on `public.events` mirrors it and the two must change together.
 *
 * Closed on purpose. Free-text event names is how analytics rots: `feed_open`,
 * `feedOpened` and `open_feed` become three metrics measuring one thing, and
 * nobody notices until a funnel is quietly missing a third of its traffic. A
 * name that isn't in this list is a type error.
 *
 * ## What belongs here
 *
 * Only actions that leave no other trace. If something creates or changes a
 * domain row, that row IS the event — recording it twice gives two sources
 * that can disagree about what happened, and the domain table is the one the
 * product actually reads.
 *
 * Already recorded elsewhere, deliberately absent:
 *
 *   a decision          -> `decisions` (append-only by contract)
 *   a stage change      -> `application_events`
 *   a networking touch  -> `contact_interactions`
 *   an LLM call         -> `llm_usage`
 *
 * ## What must never go in props
 *
 * Job descriptions, resume text, email addresses, full URLs, IP addresses.
 * Props are for ids of the user's own rows, scores, counts, positions and
 * durations. This is the table it will be most tempting to over-stuff, and
 * every byte of it is retained for 90 days against a 500MB database.
 */

/**
 * How long raw events are kept. Mirrors the default on
 * `delete_expired_events`, and the ingest cron passes it explicitly so the
 * retention window is visible in the application rather than only in a
 * function definition nobody reads.
 */
export const EVENT_RETENTION_DAYS = 90;

export const ANALYTICS_EVENTS = [
  // --- session and lifecycle
  'session_started',
  'signed_up',
  'signed_in',
  'signed_out',

  // --- onboarding. The eight screens are a `step` prop, not eight events.
  // There is no `onboarding_abandoned`: a step viewed with no matching step
  // completed IS abandonment, and recording what you can derive invites the
  // two to disagree.
  'onboarding_step_viewed',
  'onboarding_step_completed',
  'onboarding_completed',

  // --- resume
  'resume_uploaded',
  'resume_parse_failed',
  /** Which of the eight editable fields were corrected — across users, this is
   *  a standing measurement of what the parser gets wrong. */
  'resume_profile_edited',

  // --- feed
  'feed_viewed',
  'feed_filtered',
  'feed_paged',
  'card_opened',
  /** The gap everything else misses: every other signal comes from someone who
   *  acted. This is the one that says a card was read and rejected silently. */
  'card_closed_without_decision',
  /** Clicking through to the real posting — the strongest intent short of
   *  applying, and not otherwise recorded anywhere. */
  'job_url_opened',
  'feed_refreshed',

  /** A click into a coming-soon studio tool — the demand signal that decides
   *  build order. Which placeholder gets opened most is prioritisation data
   *  no survey would give us honestly. */
  'studio_viewed',

  // --- home, tracker, network, settings
  'home_viewed',
  'home_queue_started',
  'needs_you_item_actioned',
  'tracker_viewed',
  'network_viewed',
  'settings_viewed',

  // --- interview coach. Only the trace-less actions belong here: a session and
  // its turns are rows in coach_sessions and coach_turns, never events. What
  // remains is a denied mic, a fall back to text, feedback dwell, and a retry
  // prompted from the feedback view.
  'coach_mic_denied',
  'coach_voice_fallback_to_text',
  'coach_feedback_viewed',
  'coach_retry_prompted',
] as const;

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

/** The eight onboarding screens, as they exist in `src/app/onboarding/steps/`. */
export const ONBOARDING_STEPS = [
  'start',
  'intent',
  'parsing',
  'parse_failed',
  'confirm',
  'taste',
  'refine',
  'ready',
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * Props per event, so a payload is checked against the event it belongs to
 * rather than being a free `Record<string, unknown>` that drifts per call site.
 */
export interface EventProps {
  session_started: { entry_path: string; referrer_host: string | null };
  signed_up: Record<string, never>;
  signed_in: Record<string, never>;
  signed_out: Record<string, never>;

  onboarding_step_viewed: { step: OnboardingStep };
  onboarding_step_completed: { step: OnboardingStep };
  onboarding_completed: { duration_ms: number };

  resume_uploaded: { file_ext: string; bytes: number; parsed_by: 'text' | 'ocr' };
  resume_parse_failed: { reason: string };
  resume_profile_edited: { fields: string[] };

  feed_viewed: {
    tab: string;
    page: number;
    result_count: number;
    filters_active: string[];
  };
  feed_filtered: { filter: string; value: string | null };
  feed_paged: { from_page: number; to_page: number };
  // No `has_synopsis`: it is a join from job_id to jobs.synopsis, and the
  // list row does not carry it. Recording what you can derive is how two
  // answers to one question get created.
  card_opened: { job_id: string; score: number; position: number };
  card_closed_without_decision: { job_id: string; score: number; dwell_ms: number };
  job_url_opened: { job_id: string; score: number };
  feed_refreshed: Record<string, never>;

  studio_viewed: { tool: 'resume_builder' | 'cover_letter_builder' | 'interview_coach' };
  home_viewed: { needs_you_count: number; queue_count: number };
  home_queue_started: Record<string, never>;
  needs_you_item_actioned: { kind: string };
  tracker_viewed: { counts_by_stage: Record<string, number> };
  network_viewed: { contact_count: number };
  settings_viewed: { tab: string };

  coach_mic_denied: { session_id: string };
  coach_voice_fallback_to_text: {
    session_id: string;
    // 'voice_unavailable' covers both the server reporting voice off (a key
    // pulled mid-session) and a browser that cannot record at all.
    // 'voice_limit' is the day's coach call cap, reached before transcribing.
    reason: 'mic_denied' | 'stt_failed' | 'tts_failed' | 'voice_unavailable' | 'voice_limit' | 'user_choice';
  };
  coach_feedback_viewed: { session_id: string; dwell_ms: number };
  coach_retry_prompted: { session_id: string; question_id: string };
}

/** Every event carries a props entry, checked at compile time. */
type _AllEventsHaveProps = AnalyticsEvent extends keyof EventProps ? true : never;
const _check: _AllEventsHaveProps = true;
void _check;

export function isAnalyticsEvent(value: string): value is AnalyticsEvent {
  return (ANALYTICS_EVENTS as readonly string[]).includes(value);
}
