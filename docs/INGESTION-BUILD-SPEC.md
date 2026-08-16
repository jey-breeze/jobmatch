# JobMatch — Ingestion Build Spec

**Audience:** Claude Code working inside the `JobMatch` repo.
**Status:** Supersedes any ad-hoc Python scripts and any direct database changes made outside this repo. Complements `docs/WORKER-SPEC.md` — follow that document's architecture (a `worker/` execution path, "the database is the interface," existing adapters reused verbatim). This spec records the concrete decisions to build against.

---

## 0. Read first — context you need before touching anything

An earlier automated (Cowork) session worked against the Supabase database **without access to this repo**, and made changes directly to the live DB that are partly wrong. Do **not** treat the database's current triggers/constraints as intended design. Part of this work (Section 1) is reverting them and realigning the DB with this repo's migrations, which are the source of truth.

Ground rules for the whole spec:

- **Do not reimplement `fingerprint()`.** The existing content-based fingerprint in `src/lib/ingestion/normalize.ts` (company + title + coarsened-location) is deliberate — it deduplicates the *same real job* posted on multiple boards down to one row. Keep it exactly. `WORKER-SPEC.md` warns that if this logic drifts, `jobs` fills with near-duplicates.
- **Reuse, don't rebuild:** the adapters (`src/lib/ingestion/adapters/*`), `normalize.ts`, `runner.ts`, and `src/lib/matching/*` are working and tested. This spec is *upstream* of scoring; do not modify `src/lib/matching/*`.
- **Discard the prototype Python** (`discover_slugs.py`, `fetch_jobs.py`, `load_to_supabase.py`) and any standalone `.yml` workflows referencing them. Only the *discovery idea* survives, ported to TypeScript (Section 5).

### Current drifted DB state (verified) — what Section 1 must fix
- Trigger `trg_set_job_fingerprint` on `public.jobs` (+ functions `set_job_fingerprint()`, `job_fingerprint()`) — **wrong, remove.** It overwrites the app's real fingerprint with an identity hash on every write, breaking cross-source dedup.
- Unique constraints on `public.jobs`: `jobs_fingerprint_key` (**keep** — the real one) and `jobs_source_external_key` on `(source_type, external_id)` (**remove** — latent bug, see 1b).
- Columns `last_seen_at`, `is_open` were added out-of-band — **keep them**, they're wanted (Section 2).
- All ~316 existing rows have wrong (identity) fingerprints and are early build/test data — **wipe the table** and let the corrected pipeline re-ingest cleanly (Section 1c). No fingerprint recompute is needed.

---

## 1. Revert the out-of-band DB changes (do this first)

Author as a new migration in `supabase/migrations/` plus a one-off Node backfill script. This unblocks everything and stops a latent break: the app's next `npm run ingest` can error on the stray unique constraint.

1a. **Drop** trigger `trg_set_job_fingerprint` on `public.jobs`; **drop** functions `set_job_fingerprint()` and `job_fingerprint(...)`.

1b. **Drop** constraint `jobs_source_external_key`. `runner.ts` upserts with `onConflict: 'fingerprint'` only; a second unique constraint it doesn't know about will throw and abort an ingestion run.

1c. **Wipe the `jobs` table** — `truncate public.jobs cascade;` (or `delete from public.jobs;`). The ~316 existing rows are early build/test data; the corrected pipeline will re-ingest current jobs with correct content-based fingerprints from scratch, which is cleaner than reconciling old rows. `job_matches` and `decisions` are `ON DELETE CASCADE`, so they clear automatically. **Note:** this also removes the single test account's 11 decisions (4 `applied`, 7 `deny`) — confirm none are worth keeping before running. *(This replaces an earlier plan to recompute fingerprints on the old rows; no recompute script is needed.)*
- **Sequencing:** run the wipe as the *last* cleanup step, right before the corrected worker is ready to re-ingest — the feed is empty until it does.

1d. Add `last_seen_at timestamptz` and `is_open boolean not null default true` to the migration with `if not exists`, so the repo's migration history matches the live DB.

**Acceptance:** no `*_fingerprint` trigger/functions remain; only `jobs_fingerprint_key` remains as a unique constraint on `jobs`; `jobs` is empty and ready for a clean re-ingest; a subsequent `npm run ingest` completes without a constraint error and writes rows whose `fingerprint` matches `normalize.ts`.

---

## 2. Open roles only (staleness tracking)

**Goal:** users only ever see jobs that are still open.

2a. **Update-on-sight.** Every time a job appears in a fetch, set `last_seen_at = now()` and `is_open = true` — *even when the fingerprint already exists*. This requires changing `upsertJobs` in `runner.ts`, which currently uses `ignoreDuplicates: true` and therefore never touches a row it has seen before. Change to an `ON CONFLICT (fingerprint) DO UPDATE` that sets `last_seen_at = now()`, `is_open = true`.
- **Preserve the existing "first-seen wins for content" intent:** on conflict, update *only* `last_seen_at` / `is_open` (and `posted_at` if the new one is newer). Do **not** overwrite `title`/`company`/`description`/etc. from a later cross-post.
- Because `supabase-js .upsert()` can't do partial-column updates on conflict, implement via a Postgres function/RPC (e.g. `ingest_jobs(payload jsonb)`) doing `insert … on conflict (fingerprint) do update set last_seen_at = now(), is_open = true`, or an equivalent raw statement.

2b. **Reconciliation (closing dead jobs).** Use a time-window rule, which is correct under cross-source dedup: `update jobs set is_open = false where last_seen_at < now() - interval 'N days' and is_open = true`. Recommend N ≈ 2× your ingest cadence (e.g. 3–7 days). Run it after each ingest cycle. **Avoid** per-source "not in this run → closed" logic — because one row can be kept alive by any of several sources, per-source reconciliation would wrongly close jobs.

2c. **Webapp filter.** Every query/feed/API route that surfaces jobs to users must filter `is_open = true`. Audit `src/` for `.from('jobs')` reads.

**Acceptance:** re-running ingest moves `last_seen_at` forward on already-seen jobs; a job pulled from a board flips to `is_open = false` after the window; the user feed excludes closed jobs; cross-source dedup still yields one row per job.

---

## 3. Storage: drop `raw`, trim descriptions

Confirmed by reading `src/lib/matching/*`: **nothing reads `jobs.raw`**; the matcher reads only the **first ~4–6k characters** of the description (heuristic skills/industry ≈ 6k, LLM ≈ 4k); deal-breaker detection scans the full stored description.

3a. **Drop the `jobs.raw` column** (migration). Remove `raw` from the Insert in `runner.ts`. `url` + `external_id` already let you re-find a posting, so nothing of value is lost.

3b. **Lower `MAX_DESCRIPTION_CHARS`** in `normalize.ts` from `12000` → `8000`. That stays comfortably above the ~6k the matcher reads while leaving room for late-appearing deal-breaker phrases.

3c. **Cheap boilerplate stripper** in `normalize.ts`, run **before** truncation (so real content survives the cap). Deterministic string/regex work, **no AI, no per-job cost**. Remove: EEO/equal-opportunity legal statements, benefits blurbs, generic "About {company}" intros, application-instruction footers. Be conservative — when a block is ambiguous, keep it. Add unit tests mirroring `normalize.test.ts` with realistic fixtures.

**Acceptance:** `raw` column gone; stored descriptions ≤ 8000 chars; boilerplate patterns removed in tests; existing matching tests still pass (front-of-description skills/industry/deal-breaker signal unaffected).

---

## 4. Agency filtering + pending review queue

**Model:** auto-*allow* the normal long tail, auto-*block* known agencies, *queue* the suspicious middle for human review. This is also the storage valve — pending companies are not ingested until approved.

4a. **Block list.** A table of banned agencies, matched by normalized name **and** ATS slug/domain (agencies rebrand). Blocked companies are never ingested. Seed with the starter list at the end of this section; extend over time.

4b. **Company review status.** Add a `review_status` enum to the `companies` table (from `WORKER-SPEC.md` §4b): `allowed` | `pending` | `blocked`, default `allowed`. Persist so a decision never re-queues the same company.

4c. **Gate** (applied at discovery/resolve time, before creating a global `job_source` or ingesting):
- On block list (name/slug/domain) → `blocked`, skip.
- Trips a suspicion signal → `pending` (do **not** ingest its jobs yet; a small sample fetch for review is fine).
- Otherwise → `allowed`, ingest.

**Suspicion signals** (any): recruiter keywords in company name/description — `staffing`, `recruiting`, `recruiter`, `talent`, `our client`, `confidential client`; **or** a high open-role count *combined with* role-diversity across unrelated functions and many locations (the *incoherence* signal — not raw count alone, since big legit employers also post hundreds of roles). Starting numeric rule: `> 150 open roles AND spanning > 4 unrelated top-level job categories → pending`.

4d. **Review UI** (admin-only webapp page): list `review_status = 'pending'` companies **ranked by open-role count** (and/or aggregate user relevance), each with Allow / Block. Allow → `allowed` + ingest going forward. Block → `blocked` + add to block list.

4e. **Day-one default is auto-allow**, so the first large discovery run does not dump thousands of companies into the queue — only the suspicious ones surface. Keep the queue human-sized.

**Acceptance:** seeded agencies never produce rows in `jobs`; a synthetic high-volume incoherent board lands in `pending` and is not ingested; approving a pending company ingests it and it never re-queues.

**Starter agency block list** (match loosely / by domain; extend as you find more): Robert Half, TEKsystems, Insight Global, Aerotek, Actalent, Allegis Group, Aston Carter, Apex Systems, Randstad, Randstad Digital, Adecco, LHH, ManpowerGroup, Manpower, Experis, Kelly Services, Kforce, Michael Page / PageGroup, Hays, Robert Walters, Beacon Hill, Motion Recruitment, CyberCoders, Jobot, Collabera, Judge Group, System One, Yoh, Volt, Spherion, Express Employment, Signature Consultants, Mondo, Harnham, Nigel Frank, Oxford Global Resources.

### 4f. Access control — the review queue is ADMIN-ONLY

The "review queue" is not a separate store — it is `companies` rows where `review_status = 'pending'`, surfaced on a dedicated admin page (e.g. `/admin/review`). Normal users must not see it **or** be able to reach its data.

**Security is enforced at the database with RLS, not by hiding the UI.** Hiding the page alone is not protection — an authenticated user could query the table directly via the Supabase API. Build all four layers, in this order of importance:

1. **RLS (authoritative).** Enable Row-Level Security on `companies` and the block-list table at creation, and add policies that allow `select`/`insert`/`update`/`delete` **only for admins**. The worker uses the service-role key (bypasses RLS), so ingestion still works. A normal authenticated user gets **no** access to these tables — they cannot read the queue even by hitting the REST API directly. (An RLS-enabled table with no user-facing policy = deny-all to users, which is the desired default here.)
2. **Admin identity.** Add `is_admin boolean not null default false` to `public.profiles`. Add a `security definer`, `stable` helper `public.is_admin()` that returns whether the current `auth.uid()`'s profile row has `is_admin = true`; RLS policies call it. (Set yourself admin with a one-row `update profiles set is_admin = true where id = '<your auth uid>'`.)
3. **Server-side route guard.** Every `/admin/*` route verifies admin status server-side (session + `is_admin`) before rendering or returning data; non-admins get 404/redirect. Do not rely on client-side checks.
4. **UI hiding (cosmetic only).** Do not render the admin nav link or page for non-admins. This is UX, not a security boundary.

Admin mutations (allow/block a company) are admin-only writes, enforced by the same RLS. Apply the same admin-only RLS pattern to any other operator-only surfaces (e.g. the block-list management table).

---

## 5. Discovery — automatic company finding (port to TypeScript)

The one genuinely new capability. Nothing in the repo currently *finds* companies; the `WORKER-SPEC.md` resolver only guesses a slug from a name you already have. Discovery harvests confirmed-valid slugs off the open web — the inverse, and better for scale.

5a. **Reimplement in TypeScript** in the worker (per `WORKER-SPEC.md` layout), e.g. `worker/registry/discover.ts`. Logic: query the Common Crawl CDX index for each ATS host and extract the company slug.
- Hosts: Greenhouse `boards.greenhouse.io` + `job-boards.greenhouse.io`; Lever `jobs.lever.co`; Ashby `jobs.ashbyhq.com`.
- CDX query shape: `https://index.commoncrawl.org/{CRAWL}-index?url={host}/*&output=json&fl=url&page={n}` (paginate via `&showNumPages=true`; latest crawl id from `https://index.commoncrawl.org/collinfo.json`). For a quick pass, `&limit=…` on a single request.
- Slug = first path segment after the host (skip reserved segments like `embed`, `job_board`; also handle Greenhouse `embed/job_board?for={slug}`). Dedupe.

5b. **For each NEW slug**, insert a `companies` row with `ats_platform` + `ats_slug` filled and `resolution_status = 'resolved'` (the slug is already known-valid), and `review_status` per the Section 4 gate. Then the existing resolver/runner promotes `allowed` companies to **global** `job_sources` (see `WORKER-SPEC.md` §4a — make `job_sources.user_id` nullable first) and fetches them through the **existing adapters**. Do **not** build a parallel fetch/load path.

5c. **Validate before ingesting**: probe the board (the resolver's existing `GET boards-api.greenhouse.io/v1/boards/{slug}` etc.) to confirm it returns jobs — a Common-Crawl slug may be a dead board.

5d. Discovery must run where network egress is open (GitHub Actions), not a restricted/proxied environment.

**Acceptance:** a discovery run adds new resolved companies to `companies`; `allowed` ones flow into `job_sources` and produce jobs via the existing adapters; no Python anywhere in the pipeline.

---

## 6. Scheduling (GitHub Actions) — align with `WORKER-SPEC.md` §6

- `npm run ingest` (existing worker entry) on a cron, e.g. every 4–6h. Run reconciliation (2b) as part of / right after ingest.
- `npm run discover` weekly; its commit also prevents GitHub's 60-day auto-disable of scheduled workflows.
- Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`.
- Replace any earlier standalone Python workflow files with these TS worker entries.

---

## 7. Do NOT change
- `normalize.ts` `fingerprint()` logic — keep exactly; only *recompute* existing rows with it (1d).
- `src/lib/matching/*` — untouched.
- Adapter interfaces in `src/lib/ingestion/adapters/*`.

---

## 8. Suggested build order
1. **Section 1** — revert the DB drift (unblocks everything; stops the latent ingestion break).
2. **Section 3** — drop `raw`, trim descriptions (cheap, biggest storage win).
3. **Section 2** — staleness (schema already present; change the upsert + feed filter + reconciliation).
4. **Section 4** — agency block list + review queue + `companies.review_status`.
5. **Section 5** — discovery in TypeScript feeding `companies`.
6. **Section 6** — scheduling.

**Storage reality check:** the Supabase project is on the **free tier (~500 MB)**. After Sections 3–4 land, measure real per-job size and total after a live run. When you open discovery's aperture wider, upgrade to Supabase **Pro (~$25/mo, ~8 GB)** rather than fighting the ceiling.
