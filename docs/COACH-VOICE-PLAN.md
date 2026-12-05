# Interview coach voice: build plan

Goal: a mock interview that feels like talking to a person. The candidate
answers out loud and the interviewer answers back in a voice, like a real
interview. The coach ends up **voice only**: text mode was built to test that
the back-and-forth works, and it retires once voice is solid (see "Decided").

This plan builds on what exists rather than replacing it. Each phase ships on
its own, goes to testers, and has to pass its gate before the next one starts.
The phases are ordered so the cheapest, most certain improvement reaches
testers first.

**Changed 2026-11-17:** this plan is voice only. The old Phase 3 (a video
avatar) is dropped, and everything to do with video, including optional camera
coaching, now has its own plan: `docs/COACH-VIDEO-PLAN.md`. Nothing here waits
on it.

## Where the coach is today

The coach already has a **turn-based voice mode**, built and tested but switched
off in production:

- **Answering out loud:** the browser records the answer (`useRecorder.ts`), and
  on stop it goes to Groq Whisper for transcription (`src/lib/voice/stt.ts`).
- **Hearing the interviewer:** each question is synthesized by Deepgram Aura
  (`src/lib/voice/tts.ts`) and played in the page (`AudioPlayer.tsx`).
- **Off switch:** `isVoiceEnabled()` is true only when both `GROQ_API_KEY` and
  `DEEPGRAM_API_KEY` are set. Neither is set in Vercel, so testers see "Speaking
  out loud is coming soon."
- **Measuring it:** `npm run coach-latency` reports the wait a user feels
  (stop tap to first audio) and voice-session completion. Its gate: p50 at or
  under 3 s, p95 at or under 6 s, and at least 40% of started voice sessions
  completed.
- **Falling back:** a denied microphone, failed transcription or failed speech
  drops the session to text and records why (`coach_voice_fallback_to_text`).

## The workflow for every phase

1. **Spike on a branch.** Prove the riskiest part first, before polishing.
2. **Privacy before vendors.** Any new service that receives the candidate's
   voice, or any new kind of data, goes in the privacy policy, announced first
   with `PRIVACY_NOTICE` (CLAUDE.md, privacy rule).
3. **Caps before testers.** Every paid call is claimed against a per-user limit
   before it runs (`docs/SECURITY.md`), and each vendor has a hard monthly spend
   cap in its own dashboard.
4. **One PR per step**, checked in the browser on desktop Chrome, Safari and an
   iPhone, because microphones and audio playback differ most across those.
5. **Tester round, then the gate.** Ship to the current cohort
   (`docs/COACH-PILOT.md`), read `coach-latency` and the fallback events after a
   week, and collect a short "did it feel like a real interview?" rating.
6. **Go or stop.** Move on only when the gate passes. Write down what was
   learned in this file.

Friends and family test throughout, but their answers stay out of rubric
tuning, as the pilot doc says.

---

## Phase 0: Switch on the voice that exists

**Who it's for:** the second-year cohort this month.
**Size:** small. Mostly settings, one fix and a test pass.

1. **Close the uncapped speech call.** The pre-beta audit found `transcribe` in
   `studio/coach/actions.ts` runs before any usage claim. It goes into the AI
   spending limits PR, with a cap on recording length.
2. **Correct the privacy policy.** It says Groq and Deepgram both transcribe;
   recordings go only to Groq. Deepgram only reads questions aloud.
3. **Set the keys.** `GROQ_API_KEY` and `DEEPGRAM_API_KEY` in Vercel
   (production), with hard monthly caps in both dashboards
   (`docs/COACH-PILOT.md`).
4. **Device pass.** One full voice session each on desktop Chrome, desktop
   Safari, iPhone Safari and Android Chrome. Safari records `audio/mp4`, not
   webm, so check the transcription path handles it.
5. **Measure.** After a week of testers, run `npm run coach-latency`, and run
   `npm run coach-metrics` for the first measured cost per voice session (see
   "Costs" below; pricing is waiting on this number).

**Gate:** the existing one. Perceived wait p50 at or under 3 s and p95 at or
under 6 s, voice completion at or above 40%, and fewer than 1 in 10 voice
sessions falling back to text for reasons other than the user's choice.

## Phase 1: Make turns feel live

**Size:** medium. Same turn-based shape, much shorter waits.

The wait today is: the answer finishes uploading, then it's transcribed, then
Claude decides the next line, then the whole line is synthesized, then playback
starts. Each step waits for the one before. Phase 1 overlaps them.

1. **Transcribe while they speak.** Stream the microphone to Deepgram's
   real-time speech to text over a WebSocket, so the transcript is ready the
   moment they stop. The browser needs a short-lived token from our server
   (never the API key), and the vendor origin added to `connect-src` in
   `next.config.ts`. This is the step the roadmap already names first.
2. **Detect the end of an answer.** Offer "stop when I pause" alongside the stop
   button, using the streaming service's end-of-turn signal. Keep the button:
   people pause to think, and the coach promises no clock pressure.
3. **Stream the interviewer's line.** Stream Claude's reply and synthesize it a
   sentence at a time, so the first sentence plays while the rest is written.
   `splitForSpeech` already splits on sentences.
4. **Pick the voice.** Let testers hear two or three interviewer voices and
   choose the default.

**Gate:** perceived wait p50 at or under 1.5 s, and testers rate "felt like a
conversation" higher than in Phase 0.

## Phase 2: A real-time conversation

**Size:** large. A new piece of infrastructure.

Turn-based voice can't do what a live conversation does: interrupting, saying
"mm-hm," or answering as soon as the candidate stops. That needs a live audio
connection and a server process that stays up for the whole interview, which
Vercel functions are not built for.

1. **Choose the framework.** The leading option is **LiveKit Agents**: open
   source, a hosted cloud option, speech-to-text and text-to-speech plugins
   (Deepgram among them) and built-in turn detection. **Pipecat** is the main
   alternative. Confirm in a spike how Claude plugs in.
2. **Keep the brain where it is.** The interview plan, answer classifier, scoring
   and feedback stay in our code and our prompts. The new agent process only
   handles audio and timing, and calls the same coach logic. Text mode keeps
   working until it retires (see "Decided").
3. **Host the agent.** LiveKit Cloud's agent hosting, or a small always-on
   service (Fly.io, Render). Decide in the spike on cost and cold-start time.
4. **Interruptions.** The candidate can talk over the interviewer, and it stops
   and listens. The interviewer never interrupts a candidate mid-answer.
5. **Limits.** A session has a hard length cap (20 minutes) and ends cleanly at
   it. Minutes are claimed up front like the current session allowance.

**Gate:** end-to-end response under about 1 s at p50 in real use, no
increase in abandoned sessions, and a clear tester preference over Phase 1.

---

## Costs per 15-minute session (rough)

Estimated 2026-11-17 from list prices and an assumed session shape: the
candidate speaks about 9 minutes, the interviewer about 3 minutes (roughly
3,000 characters), about 12 short Claude turn calls and one scoring call.
Vendor prices move, so check each vendor's pricing page before deciding, and
replace these with `coach-metrics` numbers once Phase 0 has real sessions.

| Phase | What's added | Per session |
|---|---|---|
| 0 | Groq Whisper Turbo ($0.04/hr) about $0.006, Deepgram Aura-2 ($0.030 per 1k characters) about $0.09, Claude about $0.13 | **about $0.23** |
| 1 | Deepgram streaming transcription ($0.0048 to $0.0077 a minute) replaces Groq | **$0.26 to $0.29** |
| 2 | LiveKit agent minutes ($0.01 a minute) plus always-on listening and more Claude calls | **about $0.55** |

Claude is the largest line. The coach calls **Haiku 4.5** for turns (plan and
answer classifier) and **Sonnet 4.6** for scoring (`src/lib/llm.ts`), and the
$0.13 is the flat per-session figure `coach-metrics` already uses for those
two models. Neither the coach nor `coach-metrics` records real token counts
yet, so this line is the least certain one.

Pricing consequence: at Pro's $19 a month, 8 sessions with every one used cost
about $1.84 in Phase 0 and about $4.40 in Phase 2, so the coach keeps Pro's
margin above 75% even at full use. Voice does not need to be metered harder
than the session count.

## Pricing and entitlements

Source of truth: the locked monetization doc (Weave project,
`monetization-locked-v1`, 2026-11-17). This section is the coach's slice of it,
so the build enforces the same numbers. If the two disagree, the locked doc
wins and this section gets fixed.

| Plan | Coach sessions | Notes |
|---|---|---|
| Free | **1 session, earned** by recording an outcome (callback, interview, offer, rejection) on a tracked job | Not granted at signup. Turns the coach into the reward for the behavior the matching data depends on |
| Pro, $19/mo or $45/quarter | **8 sessions a month** | Resets each billing month, no rollover |
| Student, $9/mo (.edu) | **8 sessions a month** | Same as Pro |
| Lifetime, $149 one-time | **None included** | Coach only through packs, so lifetime cost stays bounded |
| Coach pack, $9 one-time | **5 sessions** ($1.80 each) | Any plan, including Free and Lifetime. Pack sessions don't expire and are used after the monthly allowance runs out |
| Graduate program (Plus or Insights) | Students get Pro, so 8 a month | Core tier does not include the coach |

**During the beta.** Everything is free, and every account keeps the current
**20 sessions a month** (`src/lib/entitlements/limits.ts`) so testers produce
more sessions to learn from. The table above takes effect when paid plans
launch; the code changes then, not before.

**What counts as a session.** One mock interview started, voice or real-time
(and text, while it still exists). Mode doesn't change the price, because the
cost difference between them is cents. A session that fails to start, or that
falls back to text in its first minute for a technical reason, is refunded to
the allowance automatically.

**Enforcement.** Each session is claimed against the user's allowance before
any paid call runs (`docs/SECURITY.md`), using the entitlement system: the
monthly count, the earned free session and pack balances are named
entitlements with numeric limits, so changing a number is configuration, not
code. Real-time sessions (Phase 2) also keep the 20-minute hard cap.

**When to revisit.** Change the 8-session cap or the pack price only if
`coach-metrics` shows a real session costing more than about $1.80 (the pack's
per-session price), or if usage data shows most payers hitting the cap. A
second paid tier with more coaching (the old Pro+ idea) waits for that same
usage data, around June 2027.

## Privacy, by phase

- **Phase 0:** no change once the Groq and Deepgram wording is corrected.
  Recordings are transcribed and not kept; transcripts are.
- **Phase 1:** the streaming vendor receives the candidate's voice live, possibly
  a different vendor from today. Policy update and `PRIVACY_NOTICE` first.
- **Phase 2:** the real-time service and agent host carry the candidate's audio.
  Same process. Confirm neither records or trains on it.

## Decisions for the team

1. Ship Phase 0 to the second-year cohort now, before Phase 1 exists?
   **Recommended: yes.** It's built, and testers' latency and cost numbers
   decide whether Phase 1 is urgent and confirm pricing.
2. LiveKit Agents or Pipecat for Phase 2? **Recommended: decide after a two-day
   spike of LiveKit.**
3. When does text mode retire, and what does someone without a working
   microphone get then? Today a denied microphone or a failed transcription
   drops the session to text. **Recommended:** retire text once voice passes
   the Phase 1 gate, and replace the fallback with a clear "check your
   microphone" screen plus a refunded session.
4. Who signs off on each phase's gate?

## Decided

**Voice only (2026-11-17).** The coach is a spoken interview, like a real one.
Text mode was there to test that the back-and-forth works; it stays as a
fallback until it retires (decision 3), and no new work goes into it.

**Beta keeps 20 sessions a month (2026-11-17).** More sessions mean more data
to improve the coach. Paid plans get 8 when billing launches.

**Video is a separate plan (2026-11-17).** The video avatar is dropped and
camera coaching is deferred; both are in `docs/COACH-VIDEO-PLAN.md`.
