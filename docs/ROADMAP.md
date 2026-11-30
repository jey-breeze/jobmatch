# Roadmap

The single to-do list for Weavio. Anything deferred, blocked, or decided lives
here, with the reasoning and the trigger for revisiting.

Keep it short. An item earns a real spec once it is picked up, and a finished
item leaves. This replaced `PLAN-Aug25.md` and `PROJECT-STATE 8-17.md`, both
deleted on 2026-08-22 for being stale in ways nobody could tell from reading
them. `CLAUDE.md` carries the durable architecture; this file carries intent.

**Actions live in the [Weavio Launch List](https://claude.ai/artifact/AbXHa5th1sphW7oVKhNjoH)**,
the shared checklist Jesse and James tick off (setting a Vercel variable,
submitting to a store, a decision to approve). This file keeps the why: what's
active, what waits on a trigger, and what's settled. When an item here turns
into something a person has to do or approve now, it goes on the list, and the
list points back here for the reasoning.

---

## Now

**Browser extension.** Built through the build plan's last step
(`docs/EXTENSION-BUILD-PLAN.md`): save a job from any career page to the feed
and tracker, a tailored résumé (Pro/lifetime, PDF or DOCX) put onto the
application, autofill (Greenhouse, Lever, Ashby), rate limits and request ids,
the privacy policy and Delete account, and the store package, listing and
images. Chrome now opens it as a docked side panel, and it was first run in
real Chrome on 2026-11-29 (connect works; Chrome and Edge no longer mention
tokens anywhere). **Publishing is the owners' part now**:
the steps are on the launch list, in order, with the details in
`extension/store/LISTING.md`. The domain is settled: builds point at
`https://weavio.app` (2026-11-24), the API origin baked into every build. After the unlisted Chrome listing: public, then Edge,
Firefox and Safari. Still to build: Workday autofill (lead with Workday's own
Autofill with Resume).

**One-click connect for Firefox, before the Firefox listing** (decided
2026-11-29). Firefox can't take a message from a web page, so today it
connects by pasting a token, the only place tokens still show (the panel's
paste form and Create token in Settings → Extension, shown only in Firefox).
Plan: the Firefox panel's Connect with Weavio opens
`browser.identity.launchWebAuthFlow` on the connect page; the user clicks
Connect this browser; Weavio redirects to the extension's own
`identity.getRedirectURL()` address with the token, which only that extension
can receive. The server allowlists that redirect address the way
`WEAVE_EXTENSION_IDS` allowlists Chrome IDs. No schema change and nothing new
collected. Once it works, remove the paste form and Create token.

The résumé and cover letter builder (`/studio/resume`, `/studio/cover-letter`)
and the interview coach (`/studio/coach`) are built.

**Dream companies** (`docs/DREAM-COMPANIES-PLAN.md`), phases 1 and 2 built
2026-11-29 on staging: up to 10 companies a person really wants, ranked first
when they fit, ★ on the card and rows, a feed filter, "New at your dream
companies" on Home, and their boards fetched first and on Home visits. Needs
the privacy policy update and notice in the release batch before it reaches
live. Phase 3, email alerts, is not started.

---

## Operational watch

**Database size.** 864 MB on 2026-09-24, `jobs` 836 MB of it (189k rows,
mostly descriptions). Supabase is on the **Pro plan** since 2026-09-24: 8 GB
is included and each GB past it is cheap, so the free plan's 500 MB ceiling
that forced the August incident no longer applies; storage is a cost, not a
wall. The incident's `default_transaction_read_only = 'off'` override is no
longer set (checked 2026-09-24), so Supabase's own full-disk guard is back.

The per-source insert cap went from 50 to 500 postings a run on 2026-09-24
(`DEFAULT_LIMIT_PER_SOURCE` in `runner.ts`, where the numbers are), expected to
add roughly 70k rows and 300 MB as boards are next fetched. Deleting postings
by *age* is rejected: most old postings are still listed. Deleting *dead*
listings is wanted once the index grows (see "Delete dead listings" below).
The old age-based `pruneExpiredJobs` was removed on 2026-09-25; it had never
succeeded (its request was too long) and would have deleted live listings.

**Ingest coverage.** The daily GitHub ingest couldn't reach every board inside
its time limit, and the 5-day closing rule closed live jobs on boards it
missed (1,111 boards never fetched, 543 two to seven days behind on
2026-09-24). The fix is planned in `docs/INGEST-PLAN.md`: oldest boards first
(PR 0, built), then close a job only when its own board was fetched and no
longer lists it.

**Migration history.** Closed on 2026-09-24. `supabase/migrations/` now holds
exactly what ran on live, named by the versions live recorded, and a rebuild on
a throwaway branch matched live. Keep it that way with the rules in
`docs/MIGRATIONS.md`, and rerun its rebuild test now and then.

---

## Deferred, with triggers

### Full-duplex voice for the interview coach

**Now planned:** `docs/COACH-VOICE-PLAN.md` (2026-11-04, revised 2026-11-17)
phases this work. Phase 0 switches on the turn-based voice described below,
Phase 1 is the streaming step, and Phase 2 the full-duplex layer. The coach is
voice only from here; text mode retires once voice is solid.

The coach ships turn-based in v1 (tap to answer, tap to stop, hear the next
question). Full-duplex (barge-in, voice-activity detection, the interviewer and
candidate able to talk over each other) needs a WebRTC layer (LiveKit or
Pipecat) and a persistent worker, which is a materially larger surface with more
failure modes.

**Trigger to build it:** perceived p50 latency above 4 seconds after Step 16's
optimizations (measure with `npm run coach-latency`), or user feedback that the
turn-taking feels mechanical. The cheaper intermediate step to try first is
**streaming STT during the answer** (transcribe as they speak rather than after
they stop). It cuts 1 to 2 seconds off the perceived wait but needs a
temp-token endpoint and a vendor origin added to `connect-src` in the CSP.

### Video in the interview coach

**Planned separately:** `docs/COACH-VIDEO-PLAN.md` (2026-11-17). Optional
on-device camera coaching (where the candidate looks and how much they move,
tied to moments in their answers). The video avatar was considered and
dropped; that plan's "Decided" section says why and when to revisit.

**Trigger to build it:** the voice coach passes its Phase 1 gate and the team
picks video as the next coach work.

### Batch retrain from decision history (`replayLearning`)

Fold the pure `applyDecision(state, features, tokens, action)` over a user's
`decisions` log in order, starting from `DEFAULT_WEIGHTS`, rebuilding
`scoring_weights` from history instead of from accumulated incremental nudges.

**Admin only.** Users never see or trigger it. Build it as a worker script
(`npm run replay-learning [--user=<id>]`) alongside `backfill-job-facts` and
`backfill-salary`, not as a page under `/admin`. It is rare bulk maintenance,
not a review workflow.

**Why it matters.** Learning is applied once per decision and nothing ever
re-reads the log, so changing a default weight or the learning rate strands
every existing user on weights baked under the old rules. Replay is the only
way to recompute them. Weight tuning as data arrives is blocked on this.
Secondary benefit: it makes "Start fresh" recoverable, which today it is not.

**Two things to get right.** Incremental and replay must produce identical
results, or replay silently moves users to weights they would never have
reached by using the app; that needs a property test asserting a replayed
sequence equals the same sequence applied incrementally. And run it for
everybody at once on an algorithm change, not per user ad hoc, or users end up
on different scoring generations with no record of which.

**Cost:** re-extracts features per decision. Cheap at a few hundred per user.

### LLM decision analysis

Review a user's decisions against their stated profile and surface revealed
versus stated preference ("you keep denying remote-only roles despite saying
remote is fine"). Haiku, about a penny a run. Needs a defined output: either
feed back into weights, or surface as an insight.

**Revisit when** there is enough decision volume for a pattern to be real, and
when the insight is wanted as a user feature.

### LLM cold-start scoring (wired, off)

Scoring runs on the deterministic heuristic plus the learned model. The LLM
cold-start is wired but disabled (`useLlm: false` in `refreshFeed`). It is a
marginal nudge that fades as the learned model takes over.

**Revisit when** a new user's *first* session, before any decisions exist and
cold-start is the whole score, needs better first-impression polish. Flip the
flag to A/B it. Budget currently goes to posting reads and resume parsing.

### Company enrichment (industry, headcount, logos)

Priced 2026-08-22. Worth doing, not worth paying for before traction.

The blocker was domain resolution, and it is solved: logo.dev's Search API
(`GET api.logo.dev/search?q=<name>`) returns ranked `{name, domain, logo_url}`
over 50M companies, and the free tier covers 500,000 requests a month against
the roughly 11,500 needed for every company. Use the `match` strategy, not
`typeahead`, and accept a result only when the returned canonical name
normalises equal to ours and exactly one candidate does. Generic names like
"Pillar" stay ambiguous and should fall back to the monogram.

Free tier catches: commercial use needs a visible "Logos provided by Logo.dev"
link, and self-hosting logo bytes is Pro only at $150/month, which rules out
caching images into Supabase Storage until it is worth that.

Firmographics still need a paid provider. CompanyEnrich is about $0.010 a
record ($49/month for 5,000, 500 free trial credits); Abstract is about $0.002
($99/month for 60,000, 100 free a month). People Data Labs and Clearbit are an
order of magnitude worse for this. The whole estate is a sub-$100 one-off.
Match quality is untested; both have free trials worth piloting on a known
sample.

Do not enrich everything. Open jobs concentrate: 358 companies cover 25% of the
feed, 945 cover 50%, 1,993 cover 75%, out of 5,744. Enrich by open-job count
descending and let the tail keep the monogram.

**What it buys.** `industry_match` (weight 1.0) is currently token overlap
between stated industries and the company name plus description text.
`company_size_match` (weight 0.5) is a proxy on `source_type` that returns one
of two constants across the whole index, so it discriminates nothing. Together
that is about 10% of the score running on proxies. Real, not transformative.

Storage is not a constraint: the columns are roughly 1.5 MB across 6,800 rows.

### PostHog

Deferred until closer to beta. `public.events` is live and collecting now, so
there will be real data to reason about when the conversation resumes.

The useful framing: two systems of record is bad, one record plus one analytics
projection is normal, so a split is not wrong in principle. But the
`card_opened` to decision funnel straddles the seam, so if PostHog goes in, the
decision has to be mirrored there too rather than living only in Postgres.
Costs to weigh: count reconciliation between the two, 10% to 30% event loss to
ad blockers without a server-side proxy, and identity stitching via
`identify()`.

The argument for keeping anything in Postgres is **score at decision**. It
needs a join to `job_matches` and no external tool can do it.

### Archive descriptions to object storage

Move `jobs.description` for older postings into Supabase Storage, leaving the
row and the metadata. Not deletion, nothing lost. This was the answer to the
free plan's disk ceiling; on Pro it's only a cost lever.

**Revisit when** the database nears the plan's 8 GB and the overage is worth
engineering away.

### Delete dead listings

The goal is an index of 2 million or more jobs. At about 4.4 KB a row that is
roughly 9 GB, past the Pro plan's included 8 GB, and every closed posting
still costs storage while never showing in a feed. So dead listings get
deleted, under these rules:

- **Closed, not old.** A posting is eligible only once it has been closed for
  some grace period (30 days is a starting point), so a board that briefly
  drops a job and relists it doesn't lose history. Wait until closing by board
  is on (`INGEST_CLOSE_MODE=on`), because the older 5-day rule closed live jobs.
- **Nothing a person touched.** Keep any posting with a decision (the log is
  append-only and learning replays it), an application, a coach session or a
  document. A `job_matches` row alone doesn't protect it: that's a score cache,
  and it goes with the posting.
- **Inside the database.** One service-role function that deletes in small
  batches and reports what's left, looped by the caller, like
  `close_board_unlisted`. Don't send ids through the API; that's what broke
  the old prune.
- **Run from the nightly ingest,** after closing, within its time budget.

**Build it when** closed postings are a real share of the database, or the
database nears 8 GB. Check with
`select count(*) filter (where not is_open), count(*) from jobs;`.

---

## Settled, do not relitigate

**A source reports every posting it still lists.** Staleness closes whatever
no source has reported for 5 days, so an adapter never drops postings by date
(`AdapterContext.since` is informational). Skipping postings older than the
last run closed live jobs across Greenhouse, Lever and Ashby until 2026-09-23:
91k of 103k Greenhouse jobs older than 5 days were closed, and a spot check
found most of the sampled ones still live. Past the per-source cap, known jobs
are refreshed (`touch_jobs`), not dropped.

**Seniority is never guessed.** The Level tile shows what the posting stated:
the title's level word, else "N+ yrs" from `years_experience_min`, else "Not
stated". A years to level mapping was considered and rejected. The proposed
bands were contradicted by the data (3 to 5 years is 71% *senior* titled, not
mid), and deriving seniority from years would double count, since
`experience_match` already reads that column alongside `seniority_match`.

**The score is a blend and stays one.** It answers "how much does this job
deserve your attention", which is want and can together, weighted increasingly
by what the user actually acts on. A qualification-only score would surface
jobs people are overqualified for and no longer want, and it would orphan the
learning layer, which trains on preference. The fix for a confusing score is
honest features, not a narrower definition. `experience_match` was scoped by
field on 2026-08-22 for exactly this reason.

**One candidate identity, many resume documents.** Matching is against who
someone is, not which document they last edited. If tailoring a resume moved
scores, the feed would reshuffle for no informational reason. Per-resume
identities were rejected: they would multiply `job_matches`, make every score
in the UI ambiguous, and split the learning corpus so each identity learns
several times slower.

**Company mapping needs no fuzzy matching.** 99.9% of jobs come from
Greenhouse, Ashby and Lever boards where the source is one company, and
`jobs.source_name` resolves to `companies.ats_slug`. The id is stamped at
ingest.

**The learning corpus is object storage, not a second database.** Append-only
gzipped JSONL or Parquet in Supabase Storage. Job text compresses 4x to 5x. A
second Postgres was rejected as doubling ops surface for batch queries.

**Company size in onboarding is code only.** `profiles.company_sizes` already
exists and `company_size_match` already scores on it.
