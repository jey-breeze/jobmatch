# JobMatch — Differentiation & Launch Plan
**Target: Tuesday, August 25, 2026 · 21 days · 20–30 MBA classmates as testers**

---

## 1. Where you actually are

Better than you probably think. This is not a prototype.

**Working today:**
- Next.js 16 / React 19 / Tailwind v4, Supabase (project `zfqiaccclqtbfdupqmnn`), Vercel linked (`jobmatch`)
- Real auth (password + magic link), 7-step onboarding wizard, feed with tabs/filters, 4 settings pages
- **259 jobs live** from 5 working adapters: RemoteOK (75), Lever (52), Greenhouse (50), Ashby (50), Remotive (32). Ingested as recently as a few hours ago.
- Resume upload → unpdf/mammoth extraction → LLM parse, with heuristic fallback
- Two-stage matching that is genuinely implemented, not stubbed: LLM cold-start → heuristic features → online learning that blends in as `0.8n/(n+6)`, writes to `scoring_weights`, and rescores existing matches without re-calling the LLM
- RLS on all 7 tables, `auth.uid()` scoping respected in every query, no hardcoded user IDs. **Multi-tenant is real.**
- Vercel cron at `0 7 * * *`

**Five things that will bite you before Aug 25:**

| # | Problem | Why it matters |
|---|---------|----------------|
| 1 | **Zero git commits.** Entire codebase untracked, no remote, stale `.git/index.lock` | One bad command and the launch is gone. This is the only truly unrecoverable risk on the list. |
| 2 | **Every job source is tech/remote.** Greenhouse/Lever/Ashby/RemoteOK/Remotive | Your testers are MBAs. They will open the feed, see 259 senior backend engineer roles, and close the tab. This kills the test on day one. |
| 3 | **Cold-start scoring uses `claude-opus-5`** (`src/lib/llm.ts`) | 30 users × ~500 jobs ≈ 15,000 LLM calls. At Opus rates that is roughly $700–1,500 for the beta. At 2,000 jobs it's four figures. |
| 4 | **Signup is fully open**, and `docs/DEPLOY.md:74` has a live seed account + plaintext password + anon key committed | You're about to hand the URL to 30 people. |
| 5 | **Adzuna adapter ToS**: commercial/academic use is a 14-day trial; storing and re-displaying beyond that needs written consent | Low urgency, real exposure. Drop it or email them. |

---

## 2. The competitive read (short version)

**Standout (standout.work)** — YC S26, "Your AI Talent Agent." Both sides get an agent; agents vet each other; an intro fires only on mutual yes. No applications, no cover letters. Free for talent, success-fee from companies. 10k+ builders, 60+ startups claimed. Zero independent reviews, no public pricing.

**The single most useful fact I found:** Standout's own blog concedes the model breaks for early-career — *"If you're under 3 years of experience, the math shifts... Senior candidates should skip applications. Junior candidates can use them as a real channel."* They are built for founding engineers and GTM leaders. **They explicitly do not serve your audience.**

**The rest of the field:**
- **Commoditized to worthlessness:** resume tailoring, AI cover letters, ATS match scores, autofill extensions, Kanban trackers, job aggregation. Simplify, Teal, Careerflow, and Hiring Cafe give real versions of these away free. Hiring Cafe indexes 3.6M jobs for $0. *Do not build any of this as your differentiator.*
- **Consistent user complaints:** predatory weekly billing ($13–$19.99/wk that quietly costs $56–80/mo — Jobscan, Teal, Jobright all have this in their 1-star reviews), ATS scores that don't correlate with callbacks, "AI agents" that still make you click Submit.
- **The 2026 story is the auto-apply backlash.** Greenhouse's CEO calls it the "AI doom loop": ~254 applicants per posting, applications per recruiter up 412%, LinkedIn at ~11,000 applications/minute. Employers are actively building *scarcity* mechanics to fight it — Greenhouse's "My Dream Job" gives you one flagged role per month, and those candidates hire at ~5x base rate. **The market is rotating from volume to proof-of-intent.** Your `track-only, no auto-apply` decision is on the right side of this.
- **Handshake, the student incumbent, is disinvesting.** It pivoted to Handshake AI (paying students to label data for frontier labs), laid off ~15% of core staff, and grew the AI unit from 15 to 150 people. Students describe the job board as a scam-inbound data trap.

**Conclusion:** the warm-intro agents require a track record students don't have. The student-native incumbent has walked away. The commodity layer is free. There is a real, currently-unoccupied gap.

---

## 3. The wedge: **a match score you can see and correct**

One sharp mechanic. Everything else stays lean.

*(Earlier draft of this plan proposed a cohort-trained prior plus a peer-signal display — "9 classmates saved this." Killed after one honest question: why would a user want to know their classmates are competing for the same role? The signal is only informative when it's competitive, and only non-competitive when it's uninformative — those two properties are perfectly anticorrelated, so there's no version of the feature that's both useful and doesn't make people feel worse about applying. Anonymizing it fixes a privacy problem, not that one. Dropped entirely rather than patched.)*

Every competitor in the market ships an opaque score. Jobscan users hit an 80%+ ATS match and get zero callbacks — the score doesn't correlate with outcome and nobody can tell why. That opacity is the single most consistent complaint in the category. You already built the fix and haven't turned it on: `/settings/learning` renders weight bars against defaults and top token affinities. Nobody else shows this.

### Two mechanics

**A. Elicit weights at signup, don't assume them.** Replace the current default weights (tuned for engineering roles — title 3.0, skills 2.0) with a short onboarding screen: "distribute 100 points across what matters to you" over title, industry, firm tier, salary, location, remote mode, company size. This is a **point allocation**, not a ranked list — lower cognitive load than ranking 9 items, and it's cardinal, which matters because `scoreWithWeights` normalizes by `totalWeight` and only uses relative magnitudes (`heuristic.ts:95`). A ranked list would need an invented mapping from rank to magnitude; point allocation drops straight into the existing weight vector.

Treat the result as a **prior, not a hard-set value** — stated preferences aren't revealed preferences (everyone says comp doesn't matter, then denies every job under a number). Blend it in with the same decay curve already used for learning, `0.8n/(n+6)`, so the stated weights dominate at n=0 and revealed behavior takes over by n≈30. This avoids seeding a confidently wrong prior that the user then has to spend 20 decisions unlearning.

**B. Make the drift visible and correctable.** As the user swipes, `/settings/learning` already shows learned weights against defaults. Frame it explicitly: *here's what you said mattered, here's what your behavior says, drag any bar back if we're wrong.* That three-way conversation — stated, observed, corrected — is the actual product. It's a direct, visible answer to "the score is theater."

**C. Cycle awareness — kept from the original plan.** MBA recruiting is calendar-driven in a way tech hiring is not. Add a `deadline` field and a "closing soon" sort. Low effort, high felt value, and it reinforces proof-of-intent over volume — the direction Greenhouse's own anti-doom-loop mechanics are pushing the market.

### Missing feature: firm tier

None of the current 9 features (`title_match`, `seniority_match`, `industry_match`, `location_match`, `remote_match`, `salary_match`, `company_size_match`, `skills_match`, `recency`) capture prestige/firm-tier, and `company_size_match` isn't a proxy for it. For MBA recruiting this is a top-three decision driver. Add it before building the elicitation screen — otherwise you're asking testers to weight a list that's missing the dimension they care most about.

### Why this wedge and not another
- Uses the learning loop and the `/settings/learning` UI you already built — mostly wiring, not new systems
- Solves cold-start (empty first session, the #1 churn cause in job tools) without needing a trained cohort
- No rival-incentive problem — nothing about it gets worse when a classmate uses it too
- Directly rebuts the loudest documented complaint in the category (opaque, uncorrelated match scores)
- The cohort is still valuable — just as **distribution and feedback density** (30 aligned testers giving you decision data fast), not as a shared model

**Positioning line:** *"Every job board gives you a score. JobMatch shows you why — and lets you fix it when it's wrong."*

---

## 4. Fixing the content problem

This is the biggest functional gap and it has a cheap answer.

**Do first (≈2 hours, zero new code).** Seed 30+ verified Greenhouse/Lever/Ashby board tokens. These were confirmed live on Aug 4 and cover PM, corporate strategy, corporate finance, and brand/growth — roughly half your personas:

`stripe` · `databricks` · `airbnb` · `brex` · `affirm` · `robinhood` · `chime` · `carta` · `betterment` · `gusto` · `sofi` · `marqeta` · `upstart` · `pinterest` · `reddit` · `lyft` · `cloudflare` · `twilio` · `asana` · `dropbox` · `samsara` · `instacart` · `faire` · `peloton` · `sweetgreen` · `thefarmersdog` · `flatironhealth` · `zocdoc` · `mavenclinic` (Greenhouse) · `dnb` (Lever) · `ramp` (Ashby)

**Do second (≈3–4 days) — the Workday adapter.** This is the highest-value engineering work available to you, because consulting, banking, and CPG brand management are *structurally unreachable* any other way.

```
POST https://{tenant}.wd{N}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs
Body: {"appliedFacets":{},"limit":20,"offset":0,"searchText":""}
```

Config fields: `tenant`, `datacenter` (wd1/wd3/wd5), `site` (usually `External`). Page by `offset` until `jobPostings` is empty. Two gotchas: it's POST (your `ctx.fetch` is GET-only today and needs an init arg), and the list returns relative dates ("Posted 3 Days Ago") you'll need to approximate. Fetch full descriptions lazily. Confirmed tenants: Morgan Stanley (`ms.wd5`), PwC, Goldman Sachs, Nike, Target, Unilever, P&G, and most large health systems.

**Do third if time allows (≈half a day each).** The Muse API — `?category=Business %26 Strategy | Finance | Marketing | Product Management` maps almost exactly onto your personas, 3,600 req/hr free with a key. Then SmartRecruiters and Workable, both no-auth GETs that are near-copies of your Greenhouse adapter.

**Don't build:** MBB (McKinsey/Bain/BCG all 404 on Greenhouse — bespoke portals, no public feed, scraping is fragile and ToS-hostile), Careerjet (requires per-request end-user IP — incompatible with batch ingest), JSearch (200 free calls/month), Arbeitnow/Findwork/Personio (wrong geography or wrong roles).

---

## 5. The 21-day plan

### Phase 0 — De-risk · Aug 4–6 (Tue–Thu) · ~4 hours total
- [ ] `rm .git/index.lock`, `git add -A`, first commit, push to a **private** GitHub repo
- [ ] Rotate the Supabase anon key + service role key; delete the seed account `jesse@jobmatch.test`; scrub `docs/DEPLOY.md` of the key and password; confirm `.env.local` is gitignored
- [x] **Cut LLM cost.** Switch cold-start to Haiku 4.5, *and* gate it: heuristic-score everything, LLM-score only the top ~40 per user per day. Takes the beta from ~$700–1,500 to ~$20–40. Add a per-user daily call cap so one user can't run up the bill.
- [ ] Decide on Adzuna — email them for written consent or disable the adapter
- [ ] Deploy to Vercel and confirm the app is live

### Phase 1 — Content · Aug 7–13 (Fri–Thu)

Job acquisition is being built as a **standalone worker** running outside Vercel —
full spec in [`docs/WORKER-SPEC.md`](docs/WORKER-SPEC.md). The seam is the database:
the worker writes `jobs` and `job_sources`, the webapp reads and scores. Nothing in
`src/lib/matching/` or the adapters changes.

- [ ] **Migration: `job_sources.user_id` nullable** (NULL = global source) + `runIngestionForGlobalSources`. Blocks everything else — at 300 companies × 30 users the current per-user model means 9,000 rows and 30 redundant fetches per company.
- [ ] `worker/cli.ts` + polite `fetch.ts` (per-domain throttle, jitter, robots.txt, identifying User-Agent). Adapters already accept injected `ctx.fetch`, so no adapter changes needed.
- [ ] GitHub Actions workflow; verify one real end-to-end run. Free, no 60s timeout, runs when your laptop is closed.
- [ ] Seed the 31 verified board tokens as global sources (2 hrs) — **do this Friday, highest-leverage task in the plan**
- [ ] `companies` table + resolver; seed 500–600 companies and run it. Expect 40–50% to resolve to a public ATS.
- [ ] Raise `DEFAULT_LIMIT_PER_SOURCE` above 50 for company boards (currently your hard volume ceiling: 50 × 5 sources = 250, and you have 268 jobs)
- [ ] `company_requests` table + "request a company" field in the app — doubles as your sharpest coverage-gap feedback signal
- [ ] Build the Workday adapter (3–4 days) — the only path to consulting/banking/CPG. Start with 5 tenants, not 50.
- [ ] Add `deadline` / `closes_at` to `jobs` where sources expose it
- [ ] Rewrite the LLM scoring prompt for business roles — the current 4 score bands are tuned for engineering. MBA relevance is about function + industry + firm tier, not skills overlap.
- [ ] Add a `firm_tier_match` feature (feature vector + default weight + LLM/heuristic inference from company name). Needed before Phase 2's elicitation screen, since firm tier is likely a top-three MBA decision driver and it's currently missing from all 9 features.
- [ ] **Checkpoint Aug 13:** open the feed as a fresh MBA profile. If the top 20 aren't plausible, stop and fix sources before touching the wedge. Volume targets: 8,000–12,000 total jobs, ≥40% business-function, 150–300 new/day.
- [ ] **Decision gate at the same checkpoint — generic scraper: build or skip?** Default is *skip*. Build only if total jobs is materially short of 8,000, `company_requests` shows repeated demand for specific unresolved firms, and Phases 0–1 are otherwise done. Rationale and shape in [`docs/WORKER-SPEC.md §9`](docs/WORKER-SPEC.md). Deferring costs nothing architecturally — adding a source type is a documented 3-step change.

### Phase 2 — The wedge · Aug 14–20 (Fri–Wed)
- [ ] Onboarding "distribute 100 points" screen across title, industry, firm tier, salary, location, remote mode, company size — replaces/extends the existing 7-step wizard
- [ ] Blend stated weights in as a prior using the existing `0.8n/(n+6)` decay curve, so they fade as real decisions accumulate rather than being hard-set
- [ ] Wire `/settings/learning` to show stated vs. learned side by side, with a manual override (drag a bar back) per feature
- [ ] "Closing soon" sort + deadline badge
- [ ] **Feedback instrumentation** — this is what the whole beta is for. An in-app 👍/👎 on match quality, a one-question exit prompt, and a `feedback` table. Do not rely on people emailing you.
- [ ] Simple invite-code gate on signup (still useful for controlling who's in the beta — just no shared model behind it)

### Phase 3 — Dress rehearsal · Aug 21–24 (Thu–Sun)
- [ ] 3–5 friends run the full flow cold while you watch. Don't help them. Write down every place they hesitate.
- [ ] Fix only what blocks the first session — onboarding friction and an empty/bad first feed. Nothing else.
- [ ] Load check: run ingestion + scoring for 30 seeded profiles and watch cost and cron duration (`maxDuration = 60` is tight)
- [ ] Write the 3-sentence pitch and the invite message

### Launch — Tuesday Aug 25
- [ ] Post the invite code to the class channel with a screenshot of a *good* feed, not the landing page
- [ ] Personally onboard the first 5 in the room — the cohort prior needs a few trained users before it's worth anything
- [ ] Schedule a Day-3 and Day-10 feedback prompt

---

## 6. The resume builder

Your friend's builder is being built in parallel. **Don't let it block Aug 25.** Your own upload → parse pipeline already works end to end.

Spend one afternoon defining the contract and then stop thinking about it: a JSON schema matching your existing `resumes.parsed` shape, and one authenticated `POST /api/resume/import` endpoint. Hand them the schema. If they hit it by Aug 25, great — it's a nice demo moment. If not, nothing is lost.

---

## 7. Honest risks

**Highest:** the feed still looks like a tech job board on Aug 25, or testers exhaust it in one afternoon. Everything downstream depends on Phase 1. If you're behind on Aug 13, cut the Workday adapter and ship with resolved board tokens + The Muse rather than cutting into the wedge — but know that means no consulting or banking roles, which is a visible hole to an MBA cohort.

**Sequencing trap:** the `job_sources.user_id` migration must land *before* you seed 300 companies. Trivial now, painful after.

**Second:** the elicitation prior is wrong for some testers if the point-allocation UI is confusing or people speed through it. Mitigated by the decay curve — a bad stated prior only matters until real decisions accumulate, and by Aug 20 you'll have real swipe data to check whether stated and learned weights converge or diverge.

**Third:** LLM cost. If you skip the Phase 0 cost fix, 30 active users on Opus will produce a bill you'll remember.

**Fourth:** 21 days with classes not yet started is real time, but Workday adapters are fiddly and always take longer than estimated. The Aug 13 checkpoint exists specifically to catch this.

**Not a risk:** the architecture. Multi-tenancy, RLS, and the learning loop are properly built. You are not going to have to rewrite the foundation to support 30 people.
