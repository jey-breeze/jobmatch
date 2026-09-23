-- Latency work for the voice coach (Step 16). Two additive columns, no policy
-- changes: both inherit the existing per-user RLS on their tables.
--
-- next_audio_cache lets a turn pre-synthesize the NEXT planned question's audio
-- (after the response is sent, while the candidate is answering) and stash it on
-- the session row. When the turn engine later advances to that question, the
-- action serves the cached MP3 and skips text-to-speech, taking synthesis off
-- the critical path. It holds { text, audio } (base64 MP3) or is null.
alter table public.coach_sessions
  add column next_audio_cache jsonb
    check (next_audio_cache is null or pg_column_size(next_audio_cache) <= 65536);

-- perceived_ms is the wait the user actually felt: stop-tap to first audio,
-- measured in the browser and sent with the following answer, so it lands on
-- that answer's candidate turn. The interviewer turn just before it says whether
-- that wait was for an advance or a follow-up.
alter table public.coach_turns
  add column perceived_ms int;
