-- Rate limits for the browser extension's API (extension build plan, Step 4.1).
--
-- One row per (user, bucket): a fixed window that opens on the first request
-- and counts every request until it expires, then starts again. Keyed by
-- account rather than by token, so minting more tokens doesn't raise the
-- limit. The limits themselves live in src/lib/ext/route.ts; the database only
-- counts, atomically, so they hold across serverless instances.
--
-- This sits beside the spend caps, not in place of them: claim_llm_calls still
-- bounds Anthropic calls per day and claim_entitlement bounds tailors per
-- month. This bounds request volume (page reads, ATS lookups, feed rescoring
-- after a tracker change) that those caps don't see.
--
-- Written and read only by the service role (the /api/ext routes). RLS on,
-- no policies: a signed-in user can't read or reset their own counters.

create table public.extension_rate_limits (
  user_id      uuid not null references auth.users (id) on delete cascade,
  bucket       text not null check (bucket in ('capture', 'tailor', 'track', 'read')),
  window_start timestamptz not null,
  hits         integer not null,
  primary key (user_id, bucket)
);

alter table public.extension_rate_limits enable row level security;

-- Count one request. Returns whether it is within p_limit for the current
-- p_window_seconds window and, when it isn't, how many seconds until the
-- window resets. Requests over the limit still count, so hammering doesn't
-- open a gap.
create or replace function public.hit_extension_rate_limit(
  p_user_id        uuid,
  p_bucket         text,
  p_limit          integer,
  p_window_seconds integer
)
 returns table (allowed boolean, retry_after integer)
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  now_ts     timestamptz := clock_timestamp();
  window_len interval := make_interval(secs => p_window_seconds);
  row_start  timestamptz;
  row_hits   integer;
begin
  insert into public.extension_rate_limits as r (user_id, bucket, window_start, hits)
  values (p_user_id, p_bucket, now_ts, 1)
  on conflict (user_id, bucket) do update
    set window_start = case when r.window_start + window_len <= now_ts then now_ts else r.window_start end,
        hits         = case when r.window_start + window_len <= now_ts then 1 else r.hits + 1 end
  returning r.window_start, r.hits into row_start, row_hits;

  if row_hits <= p_limit then
    return query select true, 0;
  else
    return query select false, greatest(1, ceil(extract(epoch from (row_start + window_len - now_ts)))::integer);
  end if;
end;
$function$;

revoke all on function public.hit_extension_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_extension_rate_limit(uuid, text, integer, integer) to service_role;
