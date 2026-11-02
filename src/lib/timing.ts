/**
 * Where a page's time goes: one log line per render, so "the app is slow" can be
 * answered from production logs rather than guessed at.
 *
 *   [timing] {"page":"feed","total":812,"auth":120,"resume":90,"roles":480,"build":122,"rows":2482}
 *
 * `step` closes a stretch of work, so each number is that step alone. `cold`
 * marks the first line from a fresh server instance, whose numbers include
 * start-up and shouldn't be read as the usual speed.
 *
 * These lines sit in Vercel's logs, so they hold page names, step names,
 * milliseconds and counts only: never a user id or anything from the page.
 */

type Detail = Record<string, string | number | boolean>;

let warm = false;

export function pageTimer(page: string, now: () => number = () => performance.now(), log = console.info) {
  const cold = !warm;
  warm = true;

  const started = now();
  const steps: Record<string, number> = {};
  let last = started;

  return {
    step(name: string) {
      const at = now();
      steps[name] = Math.round(at - last);
      last = at;
    },
    done(detail: Detail = {}) {
      const total = Math.round(now() - started);
      log(`[timing] ${JSON.stringify({ page, total, ...steps, ...detail, ...(cold ? { cold } : {}) })}`);
    },
  };
}
