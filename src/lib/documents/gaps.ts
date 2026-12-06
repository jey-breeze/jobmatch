/**
 * [GAP] bullets: the tailor's flags for things a posting asks for that the
 * resume doesn't show (see the ATS RULES in resume/tailor.ts).
 *
 * They are notes for the user, never resume content. They used to reach the
 * downloaded file as ordinary bullets, so a user either sent a resume with
 * "[GAP]" printed in it, or deleted the marker and sent a claim to a skill
 * they don't have, written by the app. Every download path (the Studio's Word
 * button and the extension's Word and PDF files) builds through docx.ts or
 * pdf.ts, and both strip them here, so no route can export one.
 *
 * Pure, no DOM: runs in the browser and in Node.
 */

import type { TailorContent } from '@/lib/resume/tailor';

/** "[GAP] …", also after a leading bullet character the model sometimes adds. */
const GAP_MARKER = /^\s*(?:[•*\-–]\s*)?\[\s*gap\s*\]\s*:?\s*/i;

export function isGapBullet(text: string): boolean {
  return GAP_MARKER.test(text);
}

/** The bullet's words without the marker, for showing it as a note. */
export function gapText(text: string): string {
  return text.replace(GAP_MARKER, '').trim();
}

/**
 * The content with every [GAP] bullet removed: from each role's bullets and
 * from the plain text copy (`raw`), which the builders fall back to. Returns a
 * new object; the content shown on screen keeps its gaps so they can still be
 * flagged there.
 */
export function withoutGaps(content: TailorContent): TailorContent {
  return {
    ...content,
    ...(content.experience
      ? {
          experience: content.experience.map((role) => ({
            ...role,
            bullets: role.bullets.filter((b) => !isGapBullet(b)),
          })),
        }
      : {}),
    raw: (content.raw ?? '')
      .split('\n')
      .filter((line) => !isGapBullet(line))
      .join('\n'),
  };
}
