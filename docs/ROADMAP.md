# Roadmap — deferred ideas

Things intentionally not built yet, with the reasoning and the trigger for
revisiting. Keep this short — an item earns a real spec once it's picked up.

## Periodic learning refinement (batch retrain / LLM decision analysis)

**Idea:** on a cadence (e.g. every N decisions per user), run a heavier learning
pass beyond the current per-decision online updates.

Two flavors:
- **Batch retrain (deterministic, no LLM):** recompute a user's scoring weights
  from their full `decisions` history instead of only the incremental online
  updates. Cleans up online-SGD drift → more stable weights. Cheap.
- **LLM decision analysis (Haiku, ~a penny/run):** review a user's decisions vs
  their stated profile and surface "revealed vs stated preference" patterns
  ("you keep denying remote-only roles despite saying remote is fine"). Ties to
  the "see and correct your score" differentiator. Needs a defined output —
  either feed back into weights, or surface as an insight (Insights section).

**Why deferred:** learning already runs online on every decision, so this is a
refinement, not a gap. With one user at ~55 decisions, there isn't the volume to
justify batch-vs-online work, and it's core matching-engine code (highest-stakes)
— it deserves real decision data behind it.

**Revisit when:** (a) decision volume is high enough that online-weight stability
actually matters, or (b) the "revealed vs stated" insight is wanted as a user
feature. An every-N-decisions trigger is the clean way to schedule it then.

## LLM cold-start scoring (currently off)

Scoring runs on the deterministic heuristic + learned model. The LLM cold-start
is wired but disabled (`useLlm: false` in `refreshFeed`) — it's a marginal nudge
that fades as the learned model takes over. Revisit only if a new user's *first
session* (before any decisions, when cold-start is the whole score) needs better
first-impression polish; flip the flag to A/B it. The LLM budget goes to
description reformatting and resume parsing instead.
