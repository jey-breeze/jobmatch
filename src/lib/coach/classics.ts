/**
 * The classic questions every mock interview covers, the ones the research says
 * people fear most. Kept separate from the gap-derived questions so the planner
 * can always fill a session to length even for a job with no stated asks.
 */

export interface ClassicQuestion {
  id: string;
  text: string;
  /** Whether a strong answer is a specific past incident (drives pushback). */
  expectStory: boolean;
}

const TELL_ME_ABOUT_YOURSELF: ClassicQuestion = {
  id: 'tell_me_about_yourself',
  text: 'To start, tell me about yourself.',
  expectStory: false,
};

export const TIME_YOU_FAILED: ClassicQuestion = {
  id: 'time_you_failed',
  text: 'Tell me about a time you failed. What happened, and what did you take from it?',
  expectStory: true,
};

export const CLASSICS: ClassicQuestion[] = [
  TELL_ME_ABOUT_YOURSELF,
  { id: 'why_this_role', text: 'Why this role, and why here?', expectStory: false },
  TIME_YOU_FAILED,
  { id: 'greatest_weakness', text: 'What would you call your greatest weakness?', expectStory: false },
  { id: 'why_now', text: 'Why are you looking to make a move now?', expectStory: false },
  {
    id: 'conflict_with_colleague',
    text: 'Tell me about a time you disagreed with a colleague. How did you handle it?',
    expectStory: true,
  },
];

/**
 * `n` classics, always tell_me_about_yourself first. The rest are rotated by
 * `seed` so a second session on the same job does not open with the identical
 * run of questions. Never returns more than the pool holds.
 */
export function pickClassics(n: number, seed: number): ClassicQuestion[] {
  if (n <= 0) return [];
  const rest = CLASSICS.filter((c) => c.id !== TELL_ME_ABOUT_YOURSELF.id);
  if (n === 1) return [TELL_ME_ABOUT_YOURSELF];

  const shift = ((seed % rest.length) + rest.length) % rest.length;
  const rotated = rest.map((_, i) => rest[(i + shift) % rest.length]);
  return [TELL_ME_ABOUT_YOURSELF, ...rotated.slice(0, Math.min(n - 1, rest.length))];
}
