/**
 * Pure logic behind the company monogram. No JSX, so it can be tested.
 */

/** Tint slots. Each has an AA-checked light and dark pair in globals.css. */
export const MARK_TINTS = 8;

/**
 * Initials for a company name.
 *
 * Legal suffixes are dropped — "Acme Inc" and "Acme" are the same employer and
 * should not get different marks, and "AI" as initials for "Acme Inc" is worse
 * than useless. Leading articles go for the same reason.
 *
 * Falls back to the first two characters when a name has no usable words at
 * all (a single symbol, a non-Latin script), which still gives a stable,
 * recognisable mark rather than an empty box.
 */
const NOISE = new Set([
  'inc', 'inc.', 'llc', 'l.l.c.', 'ltd', 'ltd.', 'limited', 'corp', 'corp.',
  'corporation', 'co', 'co.', 'company', 'gmbh', 'ag', 'sa', 's.a.', 'bv',
  'b.v.', 'nv', 'plc', 'pty', 'group', 'holdings', 'the', 'a',
]);

export function companyInitials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s&.-]/gu, ' ')
    .split(/[\s-]+/)
    .map((w) => w.trim())
    // Must START with a letter or digit: "Ben & Jerry" split leaves a bare
    // "&", which would otherwise be taken as the second word and render "B&".
    .filter((w) => /^[\p{L}\p{N}]/u.test(w) && !NOISE.has(w.toLowerCase()));

  if (words.length === 0) {
    // Only letters and digits survive here too — a name of pure punctuation
    // would otherwise render "!!" rather than admitting it has no initials.
    const bare = name.replace(/[^\p{L}\p{N}]/gu, '');
    return bare.slice(0, 2).toUpperCase() || '?';
  }
  if (words.length === 1) {
    // A single letter sits lopsided in the box, so when stripping suffixes has
    // left one too short to fill it, put them back: "O Group" reads as "OG",
    // not "O". Rare — one company in 4,285 — but the mark looks broken.
    if (words[0].length < 2) {
      const all = name.split(/[\s-]+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
      if (all.length > 1) return (all[0][0] + all[1][0]).toUpperCase();
    }
    // One word: two letters read better than one in a 20px box.
    return words[0].slice(0, 2).toUpperCase();
  }
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * Which tint a company gets.
 *
 * Deterministic on the name, so a company is the same colour on every screen
 * and every session — that is the whole point. Random or index-based tinting
 * would make the mark decoration; a stable one makes it recognisable before
 * the name is read.
 *
 * FNV-1a: tiny, no dependency, and spreads short similar strings (which
 * company names overwhelmingly are) far better than summing char codes, where
 * anagrams and near-identical names collide.
 */
export function companyTint(name: string): number {
  const key = name.trim().toLowerCase();
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return Math.abs(hash) % MARK_TINTS;
}
