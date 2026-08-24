/**
 * The three feed rows shown on the landing teaser. STATIC and hand-picked, not
 * pulled from the live feed: the landing is signed-out, and these are a
 * curated illustration, not real data.
 *
 * Scores are 89 / 87 / 86. The live scoring maximum is 89, so nothing here may
 * ever read 90+ — a marketing screenshot that shows a score the product cannot
 * produce is a lie the first real feed exposes.
 */
export const TEASER_ROWS = [
  { title: 'Senior Supply Chain Specialist', company: 'OpenLoop', score: 89 },
  { title: 'Program Manager', company: 'Fieldguide', score: 87 },
  { title: 'Senior Program Manager', company: 'Squarespace', score: 86 },
] as const;
