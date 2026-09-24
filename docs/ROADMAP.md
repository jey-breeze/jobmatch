# Roadmap

The single to-do list for Weave. Anything deferred, blocked, or decided lives
here, with the reasoning and the trigger for revisiting.

Keep it short. An item earns a real spec once it is picked up, and a finished
item leaves. This replaced `PLAN-Aug25.md` and `PROJECT-STATE 8-17.md`, both
deleted on 2026-08-22 for being stale in ways nobody could tell from reading
them. `CLAUDE.md` carries the durable architecture; this file carries intent.

---

## Now

**Browser extension.** Save a job from any career page to the feed and the
tracker, then a tailored résumé (Pro/lifetime, PDF or DOCX, drag into the
upload), then autofill. The build plan and its progress are in
`docs/EXTENSION-BUILD-PLAN.md`. Save, score, track, tailor, attach and autofill
(Greenhouse, Lever, Ashby) are built and awaiting their first run in real
Chrome, and so are the API's rate limits and request ids (Step 4.1), the
privacy policy at `/privacy` and Delete account (4.2), and the store package,
listing copy and images (4.3). **To publish** (`extension/store/LISTING.md`):
decide the domain (the extension is built against the vercel.app address),
set `PRIVACY_CONTACT_EMAIL`, create the Chrome Web Store developer account,
upload, then set `WEAVE_EXTENSION_IDS` and `CHROME_WEB_STORE_URL`. Workday
autofill also remains.

The résumé and cover letter builder (`/studio/resume`, `/studio/cover-letter`)
and the interview coach (`/studio/coach`) are built.

---

## Operational watch

**Database size.** 705 MB on 2026-09-23, `jobs` 677 MB of it (156k rows,
mostly descriptions). Supabase is on the **Pro plan** since 2026-09-24, so the
free plan's 500 MB ceiling that forced the August incident no longer applies;
storage is now a cost, not a wall. The incident's
`default_transaction_read_only = 'off'` override is no longer set (checked
2026-09-24), so Supabase's own full-disk guard is back.

What that changes: the per-source insert cap (Deferred, "Raise the per-source
insert cap") is now a pure cost call. Deleting old postings stays **rejected**
on evidence grounds (too few decisions to know what age stops mattering, and
deletion can't be undone); archiving descriptions to Storage remains the
non-destructive lever if cost matters.

**Migration history gap.** 32 migrations were applied directly through the
Supabase MCP between 2026-08-19 and 2026-08-25 and are **not** in
`supabase/migrations/`. The live schema is therefore ahead of the tracked
migrations for that window. Decide whether to export them (dump the applied DDL
back into timestamped files) so a fresh environment can be rebuilt from the repo
alone. The coach's own migrations (`20260921000100`–`20260921000400`) are all in
the repo; this gap predates the coach.

---

## Deferred, with triggers

### Full-duplex voice for the interview coach

The coach ships turn-based in v1 (tap to answer, tap to stop, hear the next
question). Full-duplex — barge-in, voice-activity detection, the interviewer and
candidate able to talk over each other — needs a WebRTC layer (LiveKit or
Pipecat) and a persistent worker, which is a materially larger surface with more
failure modes.

**Trigger to build it:** perceived p50 latency above 4 seconds after Step 16's
optimizations (measure with `npm run coach-latency`), or user feedback that the
turn-taking feels mechanical. The cheaper intermediate step to try first is
**streaming STT during the answer** (transcribe as they speak rather than after
they stop) — it cuts 1 to 2 seconds off the perceived wait but needs a
temp-token endpoint and a vendor origin added to `connect-src` in the CSP.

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

### Publish the browser extension

It runs today only as an unpacked developer install. Chrome and Edge don't
install extensions from outside their stores for ordinary users, so a download
from the web app can't be the real channel. A zip plus "Load unpacked" is fine
for a tester or two; it never auto-updates.

Order: an **unlisted** Chrome Web Store listing first (reachable only by link,
auto-updating; one listing also covers Brave, Arc, Opera and Edge), then public,
then Firefox Add-ons, then Safari (an Xcode app wrapper through the App Store,
$99 a year). Checklist: `docs/EXTENSION-BUILD-PLAN.md` Step 4.3.

**Revisit when** Phase 1 has been tried in real Chrome and someone beyond the
two of us should have it. **The custom domain comes first**: the API origin is
baked into every build, so moving off `jobmatch-phi-azure.vercel.app` after
publishing forces an update and strands anyone who hasn't taken it.

### Raise the per-source insert cap

Each source inserts at most its newest 50 postings per run
(`DEFAULT_LIMIT_PER_SOURCE`); the rest of a big board is only refreshed if
already known (`touch_jobs`), never added. Sampled 2026-09-23 over 60 random
global sources: median board 7 open jobs, mean 28, 4 of 60 over 50 (81, 197,
405, 439). Scaled to ~7,900 sources that is roughly 220k live postings, against
about 97k reachable under the cap. Lifting it would add on the order of 120k
rows, very roughly 500 MB at today's ~4.4 KB a row, and more daily writes.

**Revisit when** storage headroom is confirmed (see Database size) or users on
big employers' boards are missing roles. It is one constant in `runner.ts`.

### Archive descriptions to object storage

Move `jobs.description` for older postings into Supabase Storage, leaving the
row and the metadata. Not deletion, nothing lost, and Storage is a separate
1 GB quota. This is the non-destructive answer to the disk ceiling.

**Revisit when** disk headroom gets uncomfortable, which on current growth is
weeks not months.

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
