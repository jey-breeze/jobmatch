/**
 * What the Weavio site and the browser extension say to each other. No Node or
 * browser APIs here, so both sides import it, and a change to a shape breaks
 * the build on both sides at once.
 *
 * One-click connect: the site's /extension/connect page sends these with
 * `chrome.runtime.sendMessage(extensionId, …)`; the extension's background
 * script answers them.
 *
 * The extension only accepts these from the Weavio origin (its manifest's
 * `externally_connectable` plus an explicit origin check), and the site only
 * sends them to allowlisted extension IDs (extension-ids.ts).
 */

export const MSG_PING = 'weave:ping';
export const MSG_CONNECT = 'weave:connect';

export type ExtMessage = { type: typeof MSG_PING } | { type: typeof MSG_CONNECT; token: string };

export type PingResponse = { ok: true; version: string } | { ok: false; error: string };

export type ConnectError = 'origin' | 'malformed' | 'auth' | 'network' | 'server' | 'unknown';

export type ConnectResponse = { ok: true; email: string | null } | { ok: false; error: ConnectError };

// ---------------------------------------------------------------- Firefox connect

/**
 * Firefox can't take a message from a web page, so its connect runs in the
 * browser's sign-in window (`identity.launchWebAuthFlow`): the connect page,
 * opened with the extension's own redirect address, sends the browser there
 * with the token in the fragment. Firefox hands that address to the
 * extension and never loads it, and a fragment never reaches any server.
 */
export const MSG_CONNECT_WINDOW = 'weave:connect-window';

export function redirectWithToken(redirectUri: string, token: string): string {
  return `${redirectUri}#token=${encodeURIComponent(token)}`;
}

/** The token from the address the sign-in window ended on, or null. */
export function tokenFromRedirect(url: string | undefined): string | null {
  if (!url) return null;
  let hash: string;
  try {
    hash = new URL(url).hash;
  } catch {
    return null;
  }
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token')?.trim();
  return token ? token : null;
}

// ---------------------------------------------------------------- API shapes

/** A job's status in the user's feed, as `job_feed` derives it. */
export type FeedStatus = 'pending' | 'save' | 'applied' | 'deny';

/** Tracker columns, in order (the `application_stage` enum). */
export type TrackerStage = 'saved' | 'applied' | 'interview' | 'offer' | 'closed';

/** Stages the extension offers; later ones are set on the tracker. */
export type TrackChoice = 'saved' | 'applied';

/** 200 from POST /api/ext/capture. */
/**
 * The person's own title, employer and location, sent with Save: corrections
 * to what the panel read, or every field of a job added by hand. Each given
 * field wins over Weavio's reading; an empty location clears it.
 */
export interface CaptureEdits {
  title?: string;
  company?: string;
  location?: string | null;
  /** The job description as the person pasted or corrected it. */
  description?: string;
  /** Pay as typed ("$120k – $150k", "$40/hr"); Weavio reads it like a posting's pay line. */
  salary?: string;
}

export interface CaptureSaved {
  ok: true;
  jobId: string;
  /** 0-100, or null when the user has no profile to score against yet. */
  score: number | null;
  /** Weavio already had this job (from a feed or an earlier capture). */
  alreadyExisted: boolean;
  title: string;
  company: string;
  location: string | null;
  looksLikeJob: boolean;
  extraction: 'ats' | 'structured' | 'page' | 'page+llm';
  /** Where it sits for this user now. */
  status: FeedStatus;
  trackerStage: TrackerStage | null;
}

/** 200 from POST /api/ext/track. */
export interface TrackSaved {
  ok: true;
  /** The card's stage now, which may be further along than requested. */
  stage: TrackerStage;
  recorded: boolean;
}

/** Any non-200 from an extension API route. */
/**
 * Response header on every /api/ext response: the request's id, which the
 * server's log lines carry too. The popup shows it on server errors.
 */
export const REQUEST_ID_HEADER = 'X-Weave-Request-Id';

export interface ApiFailure {
  ok: false;
  error: string;
  message?: string;
}

const TAB_FOR_STATUS: Record<FeedStatus, string | null> = {
  pending: null,
  save: 'saved',
  applied: 'applied',
  deny: 'denied',
};

/**
 * The feed URL path that opens this job: the tab its status files it under,
 * and `job` to open it (the feed jumps to the page that holds it).
 */
export function feedPath(jobId: string, status: FeedStatus): string {
  const params = new URLSearchParams();
  const tab = TAB_FOR_STATUS[status];
  if (tab) params.set('tab', tab);
  params.set('job', jobId);
  return `/feed?${params.toString()}`;
}

/** The feed status a tracker choice produces. */
export function statusForChoice(choice: TrackChoice): FeedStatus {
  return choice === 'applied' ? 'applied' : 'save';
}

/**
 * Match-score bands, as the web app labels them (STRONG_SCORE / GOOD_SCORE in
 * src/components/ui.tsx; a test keeps the two equal). The extension can't
 * import the app's UI module, so the thresholds live here too.
 */
export const SCORE_BANDS = { strong: 75, good: 60 } as const;

export function scoreBandOf(score: number): 'strong' | 'good' | 'low' {
  if (score >= SCORE_BANDS.strong) return 'strong';
  if (score >= SCORE_BANDS.good) return 'good';
  return 'low';
}

// ---------------------------------------------------------------- tailoring

/** File formats the extension's tailor returns. */
export const RESUME_FORMATS = ['pdf', 'docx'] as const;
export type ResumeFormat = (typeof RESUME_FORMATS)[number];

/** How much the tailor changes: light edits, or a full rewrite. */
export const TAILOR_MODES = ['polish', 'rewrite'] as const;
export type TailorModeChoice = (typeof TAILOR_MODES)[number];

/**
 * Why POST /api/ext/tailor refused, for the popup to act on: `upgrade` offers
 * Pro, `no_resume` links to the résumé upload, `not_found` means save the job
 * first, `limit` is a spent allowance.
 */
export type TailorFailureCode = 'upgrade' | 'not_found' | 'no_resume' | 'unavailable' | 'limit' | 'tailor_failed';

/**
 * A 200 from POST /api/ext/tailor is the file itself (PDF or DOCX bytes, with
 * Content-Disposition naming it). These headers carry the rest.
 */
export const TAILOR_HEADERS = {
  filename: 'X-Weave-Filename',
  atsScore: 'X-Weave-Ats-Score',
  documentId: 'X-Weave-Document-Id',
} as const;

// ---------------------------------------------------------------- autofill

/**
 * The user's application profile (Settings → Applications, table
 * application_profiles): what forms ask that the résumé doesn't carry.
 * Every field may be null, meaning "not set": autofill leaves it for the user.
 * No answers to voluntary self-identification questions are stored;
 * `eeo_decline` only asks autofill to choose "I don't wish to answer".
 */
export interface ApplicationProfileData {
  first_name: string | null;
  last_name: string | null;
  preferred_name: string | null;
  pronouns: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  postal_code: string | null;
  linkedin_url: string | null;
  github_url: string | null;
  portfolio_url: string | null;
  website_url: string | null;
  work_authorized: boolean | null;
  needs_sponsorship: boolean | null;
  willing_to_relocate: boolean | null;
  eeo_decline: boolean;
}

/** 200 from GET /api/ext/profile. `profile` is null until the user saves one. */
export interface ProfileResponse {
  ok: true;
  profile: ApplicationProfileData | null;
}
