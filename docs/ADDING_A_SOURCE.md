# Adding a job source

There are two very different things this could mean. Almost always it's the
first one.

## 1. Another company on a source type that already exists

If the company you want publishes jobs through Greenhouse, Lever, or Ashby
(or you just want another Adzuna/USAJOBS search with different keywords),
**no code changes are needed.** Add a row to `job_sources` from Settings:

| Type | `config` keys | Where to find them |
|---|---|---|
| `greenhouse` | `board_token` | The slug in `boards.greenhouse.io/<board_token>` |
| `lever` | `company` | The slug in `jobs.lever.co/<company>` |
| `ashby` | `board_name`, `company_name` (optional display name) | The slug in `jobs.ashbyhq.com/<board_name>` |
| `remotive` | `query` (optional) | Free-text keyword |
| `remoteok` | *(none)* | — |
| `adzuna` | `app_id`, `app_key`, `query`, `country` (optional, defaults `us`) | developer.adzuna.com |
| `usajobs` | `api_key`, `email`, `query` | developer.usajobs.gov |

The Settings UI renders these fields from each adapter's `configFields`
(`src/lib/ingestion/adapters/*.ts`), so the field list above is generated,
not hand-maintained — check the adapter file if in doubt.

## 2. A genuinely new source type

This is a 3-step change, and the interface doc on `JobSourceAdapter` in
`src/lib/types.ts` is the canonical version of this list:

1. Add the type to `JOB_SOURCE_TYPES` in `src/lib/types.ts`, and to the
   `job_source_type` Postgres enum via a migration (and regenerate
   `src/lib/db.ts`).
2. Create `src/lib/ingestion/adapters/<name>.ts` exporting a
   `JobSourceAdapter`: `type`, `label`, `description`, `keyless`,
   `configFields`, and `fetchJobs(config, ctx)`. Rules `fetchJobs` must
   follow (the runner and dedupe logic assume these):
   - Respect `ctx.limit` (cap the array you return) and pass `ctx.since` to
     the upstream API when it supports date filtering.
   - Throw a descriptive `Error` on a non-2xx response or a payload shape
     that doesn't match what you expect — the runner catches it and records
     it on the source's `last_run_status`/`last_run_message`, it doesn't
     crash the whole ingestion run.
   - Never return a job with an empty `title`, `company`, or `url` — filter
     those out before returning.
   - Run descriptions through `normalizeText` / `truncateDescription` and
     locations/titles through `inferRemoteMode` (all in
     `src/lib/ingestion/normalize.ts`) so dedupe fingerprints line up with
     every other source.
   - Populate `raw` with the original item, for debugging and reprocessing.
3. Register it in `src/lib/ingestion/registry.ts`'s `ADAPTERS` map.

Nothing else needs to change — `runner.ts`, `normalize.ts`'s `fingerprint`,
and the Settings UI are all driven off the registry, not off adapter-specific
branching. If you find yourself writing `if (source.type === '...')` anywhere
outside `src/lib/ingestion/adapters/`, that's a sign the extension point
isn't being used correctly.

Add unit tests in `src/lib/ingestion/__tests__/` that call your adapter's
`fetchJobs` with a fake `ctx.fetch` returning a small captured JSON fixture —
no network calls, no live credentials, see `adapters.test.ts` for the
pattern.
