# Interview coach voice and avatar — build plan

Goal: a mock interview that feels like talking to a person. The candidate
answers out loud, the interviewer answers back in a voice, and in the last
phase the interviewer is a face on screen.

This plan builds on what exists rather than replacing it. Each phase ships on
its own, goes to testers, and has to pass its gate before the next one starts.
The phases are ordered so the cheapest, most certain improvement reaches
testers first.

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

## Phase 0 — Switch on the voice that exists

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
5. **Measure.** After a week of testers, run `npm run coach-latency`.

**Gate:** the existing one. Perceived wait p50 at or under 3 s and p95 at or
under 6 s, voice completion at or above 40%, and fewer than 1 in 10 voice
sessions falling back to text for reasons other than the user's choice.

## Phase 1 — Make turns feel live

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

## Phase 2 — A real-time conversation

**Size:** large. A new piece of infrastructure.

Turn-based voice can't do what a live conversation does: interrupting, saying
"mm-hm," or answering as soon as the candidate stops. That needs a live audio
connection and a server process that stays up for the whole interview, which
Vercel functions are not built for.

1. **Choose the framework.** The leading option is **LiveKit Agents**: open
   source, a hosted cloud option, speech-to-text and text-to-speech plugins
   (Deepgram among them), built-in turn detection, and avatar plugins for Phase 3.
   **Pipecat** is the main alternative. Confirm in a spike how Claude plugs in.
2. **Keep the brain where it is.** The interview plan, answer classifier, scoring
   and feedback stay in our code and our prompts. The new agent process only
   handles audio and timing, and calls the same coach logic. Text mode keeps
   working exactly as now.
3. **Host the agent.** LiveKit Cloud's agent hosting, or a small always-on
   service (Fly.io, Render). Decide in the spike on cost and cold-start time.
4. **Interruptions.** The candidate can talk over the interviewer, and it stops
   and listens. The interviewer never interrupts a candidate mid-answer.
5. **Limits.** A session has a hard length cap (20 minutes) and ends cleanly at
   it. Minutes are claimed up front like the current session allowance.

**Gate:** end-to-end response under about 1 s at p50 in real use, no
increase in abandoned sessions, and a clear tester preference over Phase 1.

## Phase 3 — The interviewer on video

**Size:** medium on top of Phase 2. A plugin plus product decisions.

1. **Avatar vendor trial.** Wire two vendors through the LiveKit avatar plugin
   and let testers compare blind. Candidates named in LiveKit's docs include
   **Anam** and **Beyond Presence**; **Tavus**, **Simli** and **HeyGen
   LiveAvatar** are also in the market. Judge lip-sync, how natural the face is
   while listening, start-up time and price.
2. **What the avatar receives.** Only the interviewer's text or audio. The
   candidate's camera stays off: the site's `Permissions-Policy` keeps
   `camera=()`, and nothing of the candidate's face is captured or sent.
3. **Who gets it.** Video costs far more per minute than voice (see costs), so
   it starts as a Pro feature or a limited number of sessions a month.
4. **Fallbacks.** If video fails to start or the connection is weak, the session
   continues as voice, then as text.

**Gate:** testers who try video choose it again over voice-only, at a cost per
session the plan can carry.

---

## Costs per 15-minute session (rough)

Vendor prices move and published figures disagree, so check each vendor's
pricing page before deciding. Claude's calls are the same in every phase.

| Phase | Added cost | Per session |
|---|---|---|
| 0 | Groq transcription and Deepgram speech for each turn | cents |
| 1 | Streaming transcription, about $0.005 to $0.009 a minute | about $0.10 more |
| 2 | Agent hosting and the real-time connection | depends on host; measure in the spike |
| 3 | Video avatar, about $0.01 to $0.37 a minute by vendor and tier | about $0.15 to $5.50 more |

The avatar is the cost that matters. It decides whether video is free, Pro or
capped.

## Privacy, by phase

- **Phase 0:** no change once the Groq and Deepgram wording is corrected.
  Recordings are transcribed and not kept; transcripts are.
- **Phase 1:** the streaming vendor receives the candidate's voice live, possibly
  a different vendor from today. Policy update and `PRIVACY_NOTICE` first.
- **Phase 2:** the real-time service and agent host carry the candidate's audio.
  Same process. Confirm neither records or trains on it.
- **Phase 3:** the avatar vendor receives only the interviewer's side. Name it
  in the policy anyway.

## Decisions for the team

1. Ship Phase 0 to the second-year cohort now, before Phase 1 exists?
   **Recommended: yes.** It's built, and testers' latency numbers decide
   whether Phase 1 is urgent.
2. LiveKit Agents or Pipecat for Phase 2? **Recommended: decide after a two-day
   spike of LiveKit**, since its avatar plugins also cover Phase 3.
3. Is video a Pro feature, a monthly allowance, or free during the beta?
4. Which avatar vendors go into the blind trial?
5. Who signs off on each phase's gate?
