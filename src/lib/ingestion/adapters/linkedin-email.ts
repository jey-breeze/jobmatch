import type { IngestedJob, JobSourceAdapter, SourceConfigField } from '@/lib/types';

/**
 * LinkedIn has no public jobs-search API, and scraping linkedin.com is out
 * of scope for this app (against LinkedIn's ToS, brittle, and a real legal
 * risk). This adapter exists only to make the extension point visible and
 * configurable in Settings; it throws on every call.
 *
 * Intended design, for whoever picks this up (see docs/ADDING_A_SOURCE.md):
 *   1. LinkedIn's own "job alert" emails already contain a digest of
 *      matching postings (title, company, and a tracking link back to the
 *      canonical linkedin.com/jobs/view/<id> posting). The user would
 *      forward or filter those into a mailbox this app can read (IMAP, or a
 *      provider push webhook), scoped to their own inbox — never a
 *      site-wide scrape.
 *   2. Parse each job block out of the HTML digest: title, company, and the
 *      posting link (LinkedIn wraps links in an email-click-tracking
 *      redirect that needs to be resolved/stripped to get the canonical
 *      URL).
 *   3. Map into IngestedJob the same as every other adapter. Note the alert
 *      email has no job description body or structured location — a
 *      faithful implementation likely needs a follow-up fetch of the
 *      posting page for those fields, which is real design work (and again
 *      runs into LinkedIn's scraping restrictions) rather than a small
 *      addition to this stub.
 */

const configFields: SourceConfigField[] = [
  {
    key: 'mailbox',
    label: 'Alert mailbox address',
    placeholder: 'e.g. jobalerts+linkedin@yourdomain.com',
    help: 'Not yet functional — see docs/ADDING_A_SOURCE.md.',
    required: false,
  },
];

export const linkedinEmailAdapter: JobSourceAdapter = {
  type: 'linkedin_email',
  label: 'LinkedIn (email alerts)',
  description:
    'Not yet implemented. LinkedIn has no public jobs API; this would parse forwarded job-alert emails.',
  keyless: true,
  listsWholeBoard: false,
  configFields,
  async fetchJobs(): Promise<IngestedJob[]> {
    throw new Error(
      'linkedin_email adapter is not yet implemented — see docs/ADDING_A_SOURCE.md for the intended design.',
    );
  },
};
