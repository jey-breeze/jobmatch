# Dream companies

Decided 2026-11-29. People pick up to 10 companies they really want to work
for. Their jobs rank higher in the feed, show a ★, and new ones are pointed out
on Home. Later (phase 3) a new role at a dream company sends an email.

Phases 1 and 2 are built here. Phase 3 is not started.

## Decisions

- **Name:** "Dream companies".
- **Cap:** 10 for everyone, enforced in the database. A Pro plan can raise it
  later; the cap is one constant in the cap trigger.
- **Ranking moves the job, not the number.** The match % says how well someone
  fits; a dream company doesn't change that. In the Best match sort, dream
  company jobs at or above the fit floor (50) go first, best score first, then
  everything else. Below the floor they stay where their score puts them, so a
  dream company can't fill the feed with roles in the wrong field. No change to
  `src/lib/matching/`.
- **Companies Weavio doesn't track** can be requested by name. The request sits
  in the person's list as "Waiting to be added" and counts toward the 10.
  Adding the company is still a manual or discover-run step for now.
- **No onboarding step.** Home nudges after the first few days instead.
- **Freshness costs nothing extra.** No new scheduled runs (GitHub Actions'
  free minutes are nearly used: about 1,500 of 2,000 a month go to ingest).
  Instead, two free changes:
  1. Every ingest run fetches dream company boards first. Each run reaches
     about a quarter of all boards, so a typical board is fetched every two
     days; dream boards now every run, every 12 hours.
  2. Opening Home re-fetches the viewer's dream boards that are more than two
     hours old, in the background after the page is sent. Boards are shared,
     so one person's visit refreshes them for everyone who picked that company.
  Only companies with their own job board (Greenhouse, Lever, Ashby, Workday
  and so on) can be fetched; the rest still rank and badge at normal freshness.
- **Privacy:** the list is new data Weavio keeps. The policy update and the
  in-app notice go out with the release batch later this week (2026-11-29
  decision), before this reaches live.

## Data

- `companies.display_name`: the name people know ("ConsumerEdge"), filled
  from the company's jobs. `companies.name` is often the board slug
  ("consumeredge"), which nobody searches for. Ingestion fills it for new
  companies.
- `dream_companies` (user-owned, cascades with the account): `user_id`, either
  `company_id` or `requested_name`, `created_at`. Read, add and remove only;
  RLS limits each person to their own rows. A trigger refuses an eleventh.
- `search_companies(q)`: up to 8 companies whose name matches, with open role
  counts and whether Weavio has their board. `companies` itself stays
  admin-only; this function returns names and counts only.
- `my_dream_companies()`: the viewer's list with names, open role counts and
  board status, for the same reason.
- `job_feed` gains `company_id`, so the feed can tell dream company jobs apart.

## Where it shows

- **Job card:** ☆ next to the company name adds it, ★ removes it. At the cap
  it says so and links to the list.
- **Settings → Profile → Dream companies:** search and add, remove, request a
  company Weavio doesn't track, "Checked twice a day" for boards Weavio
  fetches.
- **Feed:** a ★ on dream company rows, a "Dream companies" filter, and the
  ranking above.
- **Home:** "New at your dream companies" (open, undecided, first seen in the
  last 7 days, at or above the fit floor), shown only when there's something.
  A nudge to add dream companies from day 3 until the list has one, with
  "Not now".
- **Deny:** denying a dream company job with "Not this company" offers to take
  the company off the list.

## Phase 3, later: email alerts

Needs an email service (Resend or Postmark: a new third party, so another
privacy notice), Settings → Notifications, one-click unsubscribe, and a
schedule. Scheduled checks more often than twice a day need one of: a public
repo (unlimited Actions minutes), Vercel Pro (hourly cron), or paid Actions
minutes.
