# Interview coach video: plan

**Status: deferred.** Not in the current coach iteration, which is voice only
(`docs/COACH-VOICE-PLAN.md`). Nothing here is scheduled. Pick it up when the
voice coach has passed its Phase 1 gate and the team decides video is next.

This plan holds everything about video in the interview coach: optional
camera coaching (where the candidate looks and how much they move, tied to
moments in their answers), and the video avatar that was considered and
dropped.

## Camera-supported coaching

**Size:** medium. Runs in the browser; no new paid vendor.
**Depends on:** the voice coach (Phase 0 of the voice plan). It reads the
camera alongside whatever voice mode is running, so it can be built at any
point after voice ships.

**The bar is performance, not a feature checkbox.** Yoodli and Big Interview
already report eye contact. Ours has to be more accurate, tie every note to a
moment in an answer, connect delivery to content, and show measurable
improvement across sessions. The gate measures exactly that.

### Rules that don't bend

- **Opt-in, every session.** Labeled "Camera check (optional)." Off by default,
  one tap to skip, and the session runs identically without it.
- **Nothing leaves the browser except numbers.** Video frames are processed on
  the device and discarded. No video, image or face data is uploaded or stored
  by us or any vendor.
- **No face geometry is kept.** Landmarks exist only in memory for the frame
  being processed; only the derived per-answer summaries below are saved.
- **Measure attention and movement, never emotion.** No expression, emotion,
  "confidence" or personality scores. These are unreliable, open to bias, and
  the category leader in hiring (HireVue) dropped facial analysis for this
  reason.
- **Tips, not grades.** Delivery feedback is phrased as suggestions with the
  moment attached, never as a score about the person.
- **A user can switch off eye-contact comments** permanently in settings
  (for neurodivergent users and anyone for whom steady eye contact is not a
  goal), while keeping the rest of the coach.

### Steps

1. **Privacy and legal first.**
   - Announce with `PRIVACY_NOTICE`, then update `src/app/privacy/page.tsx` and
     `PRIVACY_UPDATED`: what is measured, that it runs on the device, that no
     video or face data is uploaded or kept, and which numbers are stored.
   - Add an explicit consent step the first time a user turns the camera on,
     written to satisfy Illinois BIPA (written notice of purpose and retention,
     and affirmative consent), shown to every user rather than geo-gated.
   - **A privacy lawyer reviews the flow and policy before it reaches live.**
     On-device processing lowers BIPA risk; it does not remove it.
2. **Permissions.** Today `Permissions-Policy` sets `camera=()` site-wide.
   Change it to allow the camera on `/studio/coach` only, update `DEPLOY.md`
   the way the microphone change was documented, and keep it blocked
   everywhere else.
3. **On-device tracking spike.** Run a face-landmark model in the browser
   (MediaPipe Face Landmarker, WASM, model file self-hosted under our origin so
   no third party sees a request). From landmarks derive two signals per
   frame: head pose and approximate gaze direction. Sample at about 10 frames a
   second. Spike questions, answered before building the rest:
   - accuracy against hand-labeled clips (looking at lens vs screen vs away);
   - CPU on a low-end laptop and an iPhone, with voice running at the same
     time; it must not push `coach-latency` past the active gate or cause
     audio glitches.
4. **Calibration (5 seconds).** Before the first question: "look at your
   camera," then "look at the question on screen." This learns the user's
   lens and screen positions, so glancing at the screen is not flagged as
   looking away. This is the main fix for the false alarms other tools are
   criticized for.
5. **The metrics (only these).** Per answer:
   - `camera_share`: share of answer time looking at the lens or the screen
     region set in calibration;
   - `look_aways`: events where gaze leaves both for more than 2 seconds, with
     start and end offsets in ms;
   - `movement_level`: low, normal or high, relative to the user's own
     baseline from calibration, not a population norm;
   - `framing_ok` (session start only): face centered, fully in frame, and lit
     well enough to see.
6. **Moment markers.** Align look-away events to the answer transcript by
   timestamp and show them as markers on the transcript. The candidate can
   replay the **audio** of that moment from the in-browser recording blob (the
   same in-session replay voice already uses); the blob is discarded when the
   session closes and is never uploaded. Replaying the moment as video would
   mean recording video in the browser, which the rules above rule out; see
   decision 3.
7. **Delivery plus content in one note.** Pass the per-answer numbers (never
   frames) into the existing Sonnet scoring call, alongside the transcript,
   rubric and the job's weak-match areas. The prompt connects delivery to the
   answer: "you looked away for most of the SQL-gap answer, which is your
   weakest match for this role; retry it." Camera-off sessions use the same
   prompt without the delivery block.
8. **Trend view.** Show each metric across the user's sessions (for example,
   look-aways on hard questions 40%, 25%, 12%). Store the per-answer numbers in
   a new user-owned table, `coach_delivery_metrics` (session id, turn id, the
   four metrics), referencing `auth.users` with `on delete cascade`, added via
   `docs/MIGRATIONS.md` (staging first).
9. **Fallbacks.** Camera denied, unsupported browser, poor lighting or a slow
   device: the session continues without the camera check and records
   `coach_camera_fallback` with the reason. The coach never blocks on the
   camera.
10. **Events.** `coach_camera_opt_in`, `coach_camera_fallback`,
    `coach_marker_replayed`, and `coach_marker_disputed` (a "this wasn't
    right" tap on any marker, which is how false flags are measured).

### Gate

- **Accuracy:** fewer than 15% of markers disputed by testers.
- **Adoption:** at least 50% of voice testers turn the camera check on at least
  once, and at least half of those use it again.
- **It works:** look-away share on retried questions falls from session 1 to
  session 3 for most camera users.
- **It costs nothing in feel:** no increase in abandoned sessions, and the
  active latency gate still passes with the camera on.
- **Benchmark:** a small head-to-head where testers run three sessions on
  Weavio and three on Yoodli, then rate which improved them more. Ship to all
  users when Weavio wins or ties.

## Cost

The camera runs on the user's device. The only added cost is a few hundred
extra tokens in the scoring call: under $0.01 a session. It is included in
every session on every plan, never a paid add-on.

## Privacy

The camera is read only in the browser. No vendor receives video, and no face
data is stored. New in the policy: that the camera check exists, is optional,
what four numbers per answer are saved, and how long they're kept (until the
user deletes them or their account). BIPA-style consent the first time, and
lawyer review before live. Announce with `PRIVACY_NOTICE` before it ships.

## Decisions for the team

1. When does video come back onto the roadmap? **Recommended:** after the voice
   coach passes its Phase 1 gate.
2. Which privacy lawyer reviews the camera consent flow, and by when?
3. Replay of a marked moment: audio only, or a video clip kept only on the
   device and deleted when the session ends (stated in the policy)?
   **Recommended: audio only**, so "nothing but numbers leaves the browser,
   and no video is kept" holds as written.
4. Run the on-device tracking spike (step 3) early, before the rest is
   scheduled? Its unknowns (accuracy, CPU on phones) are cheap to answer.

## Decided

**No video avatar (2026-11-17).** A face-rendering interviewer cost roughly
$0.15 to $5.50 per session depending on vendor and billing (whole connection
versus talking time), against a whole voice session of about $0.23 to $0.55.
It made practice feel more real but gave the candidate no feedback, and the
money and effort go further on the candidate's own delivery. Revisit only if
testers consistently say voice-only feels flat **and** a face-only vendor that
plugs into our own voice and Claude stack bills under about $1 per session.
