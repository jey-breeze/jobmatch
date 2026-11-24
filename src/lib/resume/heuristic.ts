import { EMPTY_RESUME_SIGNAL, SENIORITY_RANK, type ResumeSignal, type SeniorityLevel } from '@/lib/types';
import { highestDegreeMentioned } from '@/lib/education';
import { KNOWN_SKILLS, COMMON_INDUSTRIES } from './skills';
import { cleanResumeTitles } from './titles';

/**
 * Deterministic, dependency-free resume parser used when the LLM is
 * disabled or a `structured()` call fails. Never throws — worst case it
 * returns `EMPTY_RESUME_SIGNAL`.
 */
export function heuristicParseResume(text: string): ResumeSignal {
  try {
    const safeText = typeof text === 'string' ? text : '';
    if (!safeText.trim()) {
      return { ...EMPTY_RESUME_SIGNAL };
    }

    const skills = KNOWN_SKILLS.filter((skill) => matchesSkill(safeText, skill));
    const industries = COMMON_INDUSTRIES.filter((industry) => matchesIndustry(safeText, industry));
    const years_experience = extractYearsExperience(safeText);
    const titles = cleanResumeTitles(extractTitles(safeText));
    const seniority = inferSeniority(safeText, titles);
    const location = extractLocation(safeText);
    // A résumé states what the person HAS, so the highest degree present is the
    // answer — no required-vs-preferred reading applies here.
    const education_level = highestDegreeMentioned(safeText);

    return {
      skills: [...skills],
      years_experience,
      titles,
      industries: [...industries],
      seniority,
      education_level,
      location,
      // The deterministic parser cannot attribute years to areas — that needs
      // the dated roles read in sequence, which is what the LLM path does.
      experience_areas: [],
    };
  } catch {
    // A heuristic fallback must never throw — worst case, return nothing.
    return { ...EMPTY_RESUME_SIGNAL };
  }
}

const TITLE_KEYWORDS = [
  'engineer', 'developer', 'manager', 'designer', 'analyst', 'director',
  'consultant', 'specialist', 'lead', 'architect', 'scientist', 'coordinator',
  'executive', 'president', 'officer', 'administrator', 'associate',
  'representative', 'technician', 'nurse', 'counsel', 'attorney', 'recruiter',
  'accountant', 'strategist', 'producer', 'editor', 'intern',
];

const SENIORITY_KEYWORDS: Array<{ pattern: RegExp; level: SeniorityLevel }> = [
  { pattern: /\bintern(ship)?\b/i, level: 'intern' },
  { pattern: /\b(entry[\s-]?level|junior|jr\.?)\b/i, level: 'junior' },
  { pattern: /\bmid[\s-]?level\b/i, level: 'mid' },
  { pattern: /\b(senior|sr\.?)\b/i, level: 'senior' },
  { pattern: /\bstaff\b/i, level: 'staff' },
  { pattern: /\bprincipal\b/i, level: 'principal' },
  { pattern: /\bdirector\b/i, level: 'director' },
  { pattern: /\b(vice[\s-]?president|vp)\b/i, level: 'vp' },
  // Bare "president" only counts as exec when it's not part of "vice president".
  { pattern: /\b(chief\s+\w+\s+officer|c[eflmostx]o|founder)\b|(?<!vice[\s-])\bpresident\b/i, level: 'exec' },
];

const YEARS_PATTERNS: RegExp[] = [
  /(\d{1,2})\+?\s*(?:-|–|to)\s*\d{1,2}\s*years?/i,
  /(\d{1,2})\+?\s*years?\s*(?:of\s*)?(?:relevant\s*|professional\s*|hands-on\s*)?experience/i,
  /experience\s*[:\-]?\s*(\d{1,2})\+?\s*years?/i,
  /over\s*(\d{1,2})\s*years?/i,
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesSkill(text: string, skill: string): boolean {
  const escaped = escapeRegExp(skill);
  const isPlainWord = /^[A-Za-z0-9 ]+$/.test(skill);
  const pattern = isPlainWord ? new RegExp(`\\b${escaped}\\b`, 'i') : new RegExp(escaped, 'i');
  return pattern.test(text);
}

function matchesIndustry(text: string, industry: string): boolean {
  return text.toLowerCase().includes(industry.toLowerCase());
}

function extractYearsExperience(text: string): number | null {
  for (const pattern of YEARS_PATTERNS) {
    const match = text.match(pattern);
    const raw = match?.[1];
    if (raw) {
      const value = Number.parseInt(raw, 10);
      if (Number.isFinite(value) && value >= 0 && value <= 60) return value;
    }
  }
  return null;
}

function extractTitles(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const found: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    const line = rawLine.trim().replace(/^[-•*]\s*/, '');
    if (!line || line.length > 80) continue;
    const wordCount = line.split(/\s+/).filter(Boolean).length;
    if (wordCount === 0 || wordCount > 8) continue;

    const lower = line.toLowerCase();
    const hasKeyword = TITLE_KEYWORDS.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(lower));
    if (!hasKeyword) continue;

    if (seen.has(lower)) continue;
    seen.add(lower);
    found.push(line);
    if (found.length >= 5) break;
  }

  return found;
}

function inferSeniority(text: string, titles: string[]): SeniorityLevel | null {
  const haystack = `${text}\n${titles.join('\n')}`;
  let best: SeniorityLevel | null = null;

  for (const { pattern, level } of SENIORITY_KEYWORDS) {
    if (pattern.test(haystack)) {
      if (best === null || SENIORITY_RANK[level] > SENIORITY_RANK[best]) {
        best = level;
      }
    }
  }

  if (best) return best;
  return titles.length > 0 ? 'mid' : null;
}

/** "City, ST" or "City, State" — US-style, which is what the corpus is. */
const LOCATION_RE = /\b([A-Z][a-z]+(?:[ -][A-Z][a-z]+){0,2}),\s*([A-Z]{2}|[A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\b/;

/**
 * Best-effort "where are they based" from the résumé header.
 *
 * Only the first ~600 characters are considered: a résumé's own location sits
 * in the contact block at the top, while the body is full of employer cities
 * that would otherwise win. Deliberately conservative — a wrong location is
 * worse than none, since onboarding pre-selects it and marks it as read from
 * the résumé.
 */
export function extractLocation(text: string): string | null {
  const header = text.slice(0, 600);
  const match = header.match(LOCATION_RE);
  if (!match) return null;

  const [, city, region] = match;

  // An all-caps two-letter region is a state code, and is accepted as-is. The
  // check must come first and be case-SENSITIVE: "CO" (Colorado) collides with
  // the company suffix "Co", so a case-insensitive suffix test would throw away
  // every Colorado résumé.
  if (/^[A-Z]{2}$/.test(region)) return `${city}, ${region}`;

  // Otherwise the pair is two title-cased words, which "Acme, Inc" also
  // satisfies — reject the forms that are company suffixes rather than places.
  if (/^(Inc|LLC|Ltd|Corp|Company|GmbH|PLC|LLP|SA|BV)$/i.test(region)) return null;

  return `${city}, ${region}`;
}
