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

/**
 * Years a résumé can put toward an ask in one area.
 *
 * `exact: false` means the years come from an ADJACENT area, not the asked one
 * — real evidence, but weaker, and callers say so (the card labels it
 * "adjacent"; the scorer dampens it) rather than passing it off as a match.
 *
 * Null means "cannot answer": the résumé carries no per-area split (or no
 * total, when no area was asked). Zero-exact means the opposite — the split
 * exists and this area is simply not in it. The distinction matters: one is
 * missing evidence, the other is evidence of absence.
 */
export function yearsToward(
  areas: { area: string; years: number }[] | null | undefined,
  totalYears: number | null | undefined,
  area: string | null,
): { years: number; exact: boolean } | null {
  if (!area) {
    return totalYears == null ? null : { years: totalYears, exact: true };
  }
  if (!areas || areas.length === 0) return null;

  const direct = areas.find((a) => a.area === area);
  if (direct) return { years: direct.years, exact: true };

  const near = areas.find((a) => areasRelated(a.area, area));
  return near ? { years: near.years, exact: false } : { years: 0, exact: true };
}

/**
 * Which area a job title itself names, when it unambiguously names one.
 *
 * Exists because a posting saying "5+ years" nearly always means years in the
 * role's own field — a Supply Chain Specialist posting asking five years is
 * not asking for five years of anything. The deterministic facts extractor
 * captures the number but not the field, so without this the scorer compares
 * the bar against whole-career years and hands out near-perfect experience
 * scores to career changers (measured live: 0.98 on a job whose field the
 * résumé showed 2 of the asked 5 years in).
 *
 * Deliberately conservative, mirroring the seniority rule: only explicit
 * keywords count, and a title matching keywords from TWO different areas
 * ("Sales Operations Analyst") returns null rather than guessing. Null means
 * the scorer falls back to career years — the status quo, never worse.
 */
const TITLE_AREA_KEYWORDS: [ExperienceArea, RegExp][] = [
  ['software_engineering', /\b(software engineer|frontend|front-end|backend|back-end|full[ -]stack|devops|web developer|software developer|mobile engineer|ios|android)\b/],
  ['data', /\b(data scientist|data analyst|data engineer|machine learning|analytics engineer|business intelligence)\b/],
  ['security', /\bsecurity\b/],
  ['it', /\b(it support|help ?desk|system administrator|sysadmin)\b/],
  ['product', /\b(product manager|product owner)\b/],
  ['design', /\b(designer|ux|ui design)\b/],
  ['program_management', /\bprogram manager\b/],
  ['project_management', /\bproject manager\b/],
  ['operations', /\boperations\b/],
  ['supply_chain', /\bsupply chain\b/],
  ['logistics', /\blogistics\b/],
  ['manufacturing', /\bmanufacturing\b/],
  ['finance', /\b(finance|financial|fp&a|treasury)\b/],
  ['accounting', /\b(accountant|accounting|bookkeeper|controller|auditor)\b/],
  ['legal', /\b(legal|counsel|paralegal|attorney)\b/],
  ['sales', /\b(sales|account executive|business development)\b/],
  ['marketing', /\b(marketing|seo specialist|content strateg)\b/],
  ['customer_success', /\bcustomer success\b/],
  ['support', /\b(customer support|customer service|support specialist|support engineer)\b/],
  ['people', /\b(human resources|people operations|people partner)\b/],
  ['recruiting', /\b(recruiter|recruiting|talent acquisition)\b/],
  ['healthcare', /\b(nurse|clinician|physician|clinical|medical assistant)\b/],
  ['education', /\b(teacher|instructor|curriculum)\b/],
  ['research', /\b(research scientist|researcher)\b/],
  ['consulting', /\bconsultant\b/],
  ['general_management', /\b(general manager|chief of staff)\b/],
];

export function areaFromTitle(title: string): ExperienceArea | null {
  const t = title.toLowerCase();
  const hits = new Set<ExperienceArea>();
  for (const [area, re] of TITLE_AREA_KEYWORDS) {
    if (re.test(t)) hits.add(area);
  }
  return hits.size === 1 ? [...hits][0] : null;
}
