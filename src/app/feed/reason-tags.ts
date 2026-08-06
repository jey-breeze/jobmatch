/**
 * Fixed reason-tag set offered alongside free-text notes when recording a
 * decision. Not part of the domain model in src/lib/types.ts (decisions.
 * reason_tags is just text[]) — this is UI-only vocabulary.
 */
export const REASON_TAGS = [
  { key: 'too_junior', label: 'Too junior' },
  { key: 'too_senior', label: 'Too senior' },
  { key: 'comp_too_low', label: 'Comp too low' },
  { key: 'wrong_location', label: 'Wrong location' },
  { key: 'not_my_industry', label: 'Not my industry' },
  { key: 'great_fit', label: 'Great fit' },
] as const;

export type ReasonTagKey = (typeof REASON_TAGS)[number]['key'];
