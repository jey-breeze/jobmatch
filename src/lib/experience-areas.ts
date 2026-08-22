/**
 * A fixed vocabulary of work areas, shared by the job reader and the résumé
 * parser.
 *
 * Both sides must name an area with the same word or the matching is theatre:
 * a posting saying "finance" and a résumé saying "FP&A" would never meet if
 * either side wrote free text. So both are constrained to this list, and the
 * model picks the closest entry rather than inventing a label.
 *
 * Deliberately coarse. The question it answers is "are these the same KIND of
 * work?", not "is this the same job". Splitting `finance` from `accounting`
 * already risks a false miss; splitting it further would guarantee one.
 */
export const EXPERIENCE_AREAS = [
  'software_engineering',
  'data',
  'security',
  'it',
  'product',
  'design',
  'program_management',
  'project_management',
  'operations',
  'supply_chain',
  'logistics',
  'manufacturing',
  'finance',
  'accounting',
  'legal',
  'sales',
  'marketing',
  'customer_success',
  'support',
  'people',
  'recruiting',
  'healthcare',
  'education',
  'research',
  'consulting',
  'general_management',
] as const;

export type ExperienceArea = (typeof EXPERIENCE_AREAS)[number];

export const AREA_LABELS: Record<ExperienceArea, string> = {
  software_engineering: 'software engineering',
  data: 'data',
  security: 'security',
  it: 'IT',
  product: 'product',
  design: 'design',
  program_management: 'program management',
  project_management: 'project management',
  operations: 'operations',
  supply_chain: 'supply chain',
  logistics: 'logistics',
  manufacturing: 'manufacturing',
  finance: 'finance',
  accounting: 'accounting',
  legal: 'legal',
  sales: 'sales',
  marketing: 'marketing',
  customer_success: 'customer success',
  support: 'support',
  people: 'people / HR',
  recruiting: 'recruiting',
  healthcare: 'healthcare',
  education: 'education',
  research: 'research',
  consulting: 'consulting',
  general_management: 'general management',
};

/**
 * Areas close enough that experience in one counts toward the other.
 *
 * Symmetric and deliberately short. This exists so a résumé saying
 * `accounting` is not treated as a total stranger to a posting asking for
 * `finance` — the alternative is telling someone they do not meet a bar they
 * clearly clear. Anything less obvious than these pairs is left to fail, and
 * fails to `unknown` rather than to `unmet`.
 */
const ADJACENT: [ExperienceArea, ExperienceArea][] = [
  ['finance', 'accounting'],
  ['program_management', 'project_management'],
  ['operations', 'supply_chain'],
  ['supply_chain', 'logistics'],
  ['customer_success', 'support'],
  ['customer_success', 'sales'],
  ['people', 'recruiting'],
  ['software_engineering', 'it'],
  ['data', 'research'],
];

export function areasRelated(a: string, b: string): boolean {
  if (a === b) return true;
  return ADJACENT.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}
