/**
 * Which jobs a scoring run looks at, when the exact target title finds too few.
 *
 * The picker used to search each target title as one phrase. "Commercial Real
 * Estate Manager" appears in no job title, so an account with titles like that
 * was scored on nothing, every night, with no error (four of the first nine
 * beta accounts on 2026-11-12). Real estate jobs were there: 305 of them.
 *
 * So the search widens in tiers, each used only while the run still has room:
 *
 *   1. the exact title (titleTerms in score.ts, unchanged)
 *   2. every word of the title, in any order
 *   3. each pair of neighboring FIELD words ("customer success", "real estate")
 *   4. the one field word, for titles that have just one ("operations")
 *   5. recent jobs, only when tiers 1-4 found nothing at all (score.ts)
 *
 * FIELD words say what the work is. RANK words say the level or the kind of
 * seat (manager, coordinator, intern) and match far too much on their own:
 * "manager" is in 38,054 open job titles. Keeping field words in pairs is what
 * stops "Customer Success Manager" from reaching "Customer Service" roles: the
 * two share only "customer", and "customer" alone is never searched.
 *
 * Within a tier, jobs whose titles hold more of the account's field words come
 * first. The scorer still decides the order of the feed; this only decides
 * which jobs get scored at all.
 *
 * Words are matched from the start of a word in the title, so "estate" finds
 * "Estates" and "manage" (from "management") finds "Manager". Each is reduced
 * to letters and digits, so nothing in it can change the database's pattern.
 */

/** The level a title states. Matches the words the scorer's titleFit ignores. */
const LEVEL_WORDS = new Set([
  'senior', 'sr', 'junior', 'jr', 'staff', 'principal', 'lead', 'head',
  'associate', 'assistant', 'entry', 'level', 'mid', 'ii', 'iii', 'iv', 'i',
  'remote', 'hybrid', 'contract', 'temporary', 'part', 'time', 'full',
]);

/**
 * The kind of seat, not the field. Kept in tier 2 (the whole title) and left
 * out of tiers 3 and 4.
 */
const RANK_WORDS = new Set([
  'manager', 'mgr', 'coordinator', 'specialist', 'representative', 'rep',
  'director', 'officer', 'administrator', 'supervisor', 'generalist',
  'intern', 'internship', 'aide', 'worker', 'trainee', 'apprentice', 'fellow',
]);

const STOP_WORDS = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

/**
 * The shortest word a group may rest on. The title index can't narrow by a
 * two-letter word, so a group made only of those ("AI") would read every title.
 */
const MIN_INDEXED = 3;

/** Groups per tier, so a long list of titles can't build an enormous query. */
const MAX_GROUPS = 40;

/**
 * A word cut to the part every form of it starts with: plurals lose their "s"
 * ("operations" finds "Operational") and "-ment" goes ("management" finds
 * "Manager"). Never shorter than three letters.
 */
export function stem(word: string): string {
  let w = word;
  if (w.length > 6 && w.endsWith('ment')) w = w.slice(0, -4);
  else if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w.length >= MIN_INDEXED ? w : word;
}

/** A title's words, lowercased, without digits-only tokens, stop words or level words. */
export function titleWords(title: string): string[] {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 0 && !/^\d+$/.test(w) && !STOP_WORDS.has(w) && !LEVEL_WORDS.has(w));
  return [...new Set(words.map(stem))];
}

/** The words of a title that say what the work is. */
export function fieldWords(title: string): string[] {
  return titleWords(title).filter((w) => !RANK_WORDS.has(w));
}

export interface TitleTier {
  name: 'all-words' | 'field-pairs' | 'single-field';
  /** Each group is words joined by a space; a job must contain every word of one group. */
  groups: string[];
}

export interface TitlePlan {
  tiers: TitleTier[];
  /** Every field word across the titles. More of them in a job title ranks it higher. */
  rankWords: string[];
}

function usable(group: string[]): boolean {
  return group.some((w) => w.length >= MIN_INDEXED);
}

/** Tiers 2 to 4 for these target titles. Tier 1 and the recency fallback live in score.ts. */
export function titleTiers(targetTitles: readonly string[]): TitlePlan {
  const seen = new Set<string>();
  const add = (into: string[], group: string[]) => {
    if (!usable(group) || into.length >= MAX_GROUPS) return;
    const key = group.join(' ');
    if (seen.has(key)) return;
    seen.add(key);
    into.push(key);
  };

  const allWords: string[] = [];
  const pairs: string[] = [];
  const singles: string[] = [];
  const rankWords = new Set<string>();

  for (const title of targetTitles) {
    const words = titleWords(title);
    const field = words.filter((w) => !RANK_WORDS.has(w));
    for (const w of field) if (w.length >= MIN_INDEXED) rankWords.add(w);

    // A one-word title is already searched whole by tier 1.
    if (words.length >= 2) add(allWords, words);
    if (field.length >= 2) {
      for (let i = 0; i + 1 < field.length; i++) add(pairs, [field[i], field[i + 1]]);
    } else if (field.length === 1) {
      add(singles, field);
    }
  }

  const tiers: TitleTier[] = [];
  if (allWords.length) tiers.push({ name: 'all-words', groups: allWords });
  if (pairs.length) tiers.push({ name: 'field-pairs', groups: pairs });
  if (singles.length) tiers.push({ name: 'single-field', groups: singles });
  return { tiers, rankWords: [...rankWords] };
}
