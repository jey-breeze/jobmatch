/**
 * Degree vocabulary, shared by job postings and resumes.
 *
 * The two ask different questions of the same words. A posting states what it
 * REQUIRES, so it needs required-vs-preferred logic ("Master's preferred" is
 * not a requirement). A resume states what someone HAS, where that distinction
 * is meaningless and the answer is simply the highest degree present.
 *
 * The patterns live here so both readings share one definition. They are the
 * fiddly part — bare abbreviations are ambiguous in ways that matter, and
 * getting them wrong on either side hides jobs from people who qualify.
 */

export const EDUCATION_LEVELS = ['associates', 'bachelors', 'masters', 'phd'] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const EDUCATION_LABELS: Record<EducationLevel, string> = {
  associates: "Associate's",
  bachelors: "Bachelor's",
  masters: "Master's",
  phd: 'Doctorate',
};

export const EDUCATION_RANK: Record<EducationLevel, number> = {
  associates: 1,
  bachelors: 2,
  masters: 3,
  phd: 4,
};

/** Apostrophes are as often curly as straight, and "Bachelor degree" has none. */
const AP = "['’]?s?";

/**
 * Context that makes an ambiguous token a degree.
 *
 * "MS" is Microsoft far more often than Master of Science ("MS Office", "MS
 * Excel"), "MA" is Massachusetts, and "Master of Priorities" is a personality
 * trait someone put on a job ad. Every ambiguous form needs degree-shaped
 * context after it: "MS in Statistics", "BS/MS", "MS or PhD", "M.S. degree".
 */
const DEGREE_CONTEXT = String.raw`(?=\s*(?:degree|in\s+[A-Za-z]|\/|\s+or\s+|,?\s*\())`;

export const DEGREE_PATTERNS: { level: EducationLevel; re: RegExp }[] = [
  { level: 'phd', re: new RegExp(String.raw`\b(ph\.?\s?d|doctorate|doctoral)\b`, 'i') },
  {
    level: 'masters',
    re: new RegExp(
      String.raw`\b(mba\b|m\.b\.a\.|master${AP}\b${DEGREE_CONTEXT}|master${AP}\s+of\s+(?:science|arts|business|engineering|education|fine\s+arts|public|laws|social\s+work|architecture|philosophy))`,
      'i',
    ),
  },
  // Dotted abbreviations are unambiguous and need no context: Microsoft is
  // written "MS", never "M.S.". This matters for resumes, which routinely write
  // "M.S. Statistics" with no "in" — the context rule below would reject that,
  // and a degree the candidate holds would go unread.
  { level: 'masters', re: new RegExp(String.raw`\b(m\.s\.?c?|m\.a\.)(?![A-Za-z])`, 'i') },
  {
    level: 'masters',
    re: new RegExp(String.raw`\b(msc|ms|ma)(?![A-Za-z])` + DEGREE_CONTEXT, 'i'),
  },
  {
    level: 'bachelors',
    re: new RegExp(
      String.raw`\b(undergraduate degree|bachelor${AP}\b${DEGREE_CONTEXT}|bachelor${AP}\s+of\s+(?:science|arts|business|engineering|fine\s+arts))`,
      'i',
    ),
  },
  { level: 'bachelors', re: new RegExp(String.raw`\b(b\.s\.?c?|b\.a\.)(?![A-Za-z])`, 'i') },
  {
    level: 'bachelors',
    re: new RegExp(String.raw`\b(bsc|bs|ba)(?![A-Za-z])` + DEGREE_CONTEXT, 'i'),
  },
  { level: 'associates', re: new RegExp(String.raw`\b(associate${AP}\s+degree)\b`, 'i') },
];

/** Every degree mentioned in the text, with where it appears, in order. */
export function degreeMentions(text: string): { level: EducationLevel; index: number }[] {
  const found: { level: EducationLevel; index: number }[] = [];

  for (const { level, re } of DEGREE_PATTERNS) {
    const global = new RegExp(re.source, 'gi');
    let match: RegExpExecArray | null;
    while ((match = global.exec(text)) !== null) {
      found.push({ level, index: match.index });
    }
  }

  return found.sort((a, b) => a.index - b.index);
}

/**
 * The highest degree a text claims — the resume reading.
 *
 * No required-vs-preferred logic: a resume listing a BS and an MS describes
 * someone who holds both, and the MS is the answer. Contrast
 * `extractEducation` in ingestion/job-facts.ts, which reads a posting and must
 * discard degrees it merely prefers.
 */
export function highestDegreeMentioned(text: string): EducationLevel | null {
  if (!text) return null;

  let best: EducationLevel | null = null;
  for (const { level } of degreeMentions(text)) {
    if (!best || EDUCATION_RANK[level] > EDUCATION_RANK[best]) best = level;
  }
  return best;
}
