/**
 * Visa sponsorship: the one place that reads a posting's sponsorship
 * language, and the checklist row it becomes for the person reading it.
 *
 * There used to be two patterns for "doesn't sponsor": the posting reader's
 * (job-facts.ts) and the deal breaker's (features.ts). They disagreed, so
 * "not able to sponsor" or "does not offer sponsorship" set the job's
 * sponsorship to not offered while the "No visa sponsorship" deal breaker
 * never fired on the same posting. Both read this one now.
 *
 * Pure: no I/O, safe in the browser.
 */

import type { RequirementRow } from './requirements';

/** The posting says it won't sponsor. */
export const NO_SPONSORSHIP_RE =
  /\b(unable\s+to\s+sponsor|cannot\s+sponsor|not\s+(?:be\s+)?(?:able\s+to\s+)?sponsor|no\s+(?:visa\s+)?sponsorship|sponsorship\s+is\s+not\s+available|do(?:es)?\s+not\s+(?:offer|provide)\s+sponsorship|without\s+sponsorship)\b/i;

/** The posting says it will. */
export const SPONSORSHIP_OFFERED_RE =
  /\b(sponsorship\s+(?:is\s+)?available|will\s+sponsor|we\s+sponsor|visa\s+sponsorship\s+(?:is\s+)?(?:offered|provided|available)|offer\s+(?:visa\s+)?sponsorship|happy\s+to\s+sponsor)\b/i;

/** What the posting says about sponsorship, as stored on `jobs.sponsorship`. */
export type PostingSponsorship = 'offered' | 'not_offered' | 'unstated';

/**
 * The card's sponsorship row for this reader, or null when it would only be
 * noise.
 *
 * `needsSponsorship` is the reader's own answer from Settings → Applications
 * ("Will you now or in the future need visa sponsorship?"), null when they
 * haven't answered. Someone who needs sponsorship sees a row on every job,
 * since silence is itself the thing they need to know. Everyone else sees one
 * only when the posting says it doesn't sponsor.
 *
 * Shown on the card, never counted in the score: it's paperwork, not fit
 * (see qualificationRows).
 */
export function sponsorshipRow(
  sponsorship: string | null | undefined,
  needsSponsorship: boolean | null | undefined,
): RequirementRow | null {
  if (needsSponsorship === true) {
    if (sponsorship === 'not_offered') {
      return {
        label: "Doesn't sponsor visas",
        status: 'unmet',
        reason: "the posting says it doesn't sponsor, and you said you'll need sponsorship",
      };
    }
    if (sponsorship === 'offered') {
      return { label: 'Offers visa sponsorship', status: 'met', reason: 'the posting says it sponsors visas' };
    }
    return {
      label: 'Visa sponsorship',
      status: 'unknown',
      reason: "the posting doesn't say whether it sponsors; ask before you apply",
    };
  }

  if (sponsorship !== 'not_offered') return null;
  return needsSponsorship === false
    ? { label: 'Must already be authorised to work here', status: 'met', reason: "you said you won't need sponsorship" }
    : {
        label: 'Must already be authorised to work here',
        status: 'unknown',
        reason: "the posting doesn't sponsor visas",
      };
}
