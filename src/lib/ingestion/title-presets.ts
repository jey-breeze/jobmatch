/**
 * Job-title presets for keyword boards that search by title (USAJOBS today).
 *
 * The beta cohort is MBA and business students. Federal postings do not use
 * private-sector titles — there is almost no "Associate", "Brand Manager" or
 * "Management Consultant" on USAJOBS — so this list uses the federal titles
 * those roles actually go by. The comment on each group names the private-sector
 * role it stands in for, so the list can be tuned against what testers target.
 *
 * Titles are matched against the posting title, not the whole posting, so each
 * one should be a title a federal agency would really print.
 */
export const MBA_FEDERAL_TITLES: readonly string[] = [
  // Strategy / general management (consulting, corporate strategy, chief of staff)
  'Management and Program Analyst',
  'Management Analyst',
  'Program Analyst',
  'Strategic Planner',
  'Policy Analyst',

  // Program and project leadership (program / project / operations manager)
  'Program Manager',
  'Project Manager',

  // Finance (corporate finance, FP&A, audit, accounting)
  'Financial Analyst',
  'Budget Analyst',
  'Financial Management Specialist',
  'Auditor',
  'Accountant',

  // Economics and analytics (economics, data, quantitative strategy)
  'Economist',
  'Operations Research Analyst',
  'Data Scientist',

  // Operations and supply chain
  'Logistics Management Specialist',
  'Supply Chain Management Specialist',

  // Business development, procurement and product (BD, sourcing, PM)
  'Business and Industry Specialist',
  'Contract Specialist',
  'Grants Management Specialist',
  'Product Manager',

  // Marketing and communications
  'Marketing Specialist',
  'Public Affairs Specialist',
];

/**
 * Split a free-text title list from source config ("A, B; C") into clean,
 * de-duplicated titles. Commas, semicolons and newlines all separate.
 */
export function parseTitleList(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]/)) {
    const title = part.trim().replace(/\s+/g, ' ');
    const key = title.toLowerCase();
    if (title && !seen.has(key)) {
      seen.add(key);
      out.push(title);
    }
  }
  return out;
}
