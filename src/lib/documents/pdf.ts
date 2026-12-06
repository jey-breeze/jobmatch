/**
 * A tailored resume or cover letter (`TailorContent`) as a PDF (extension plan
 * Step 2.3), laid out like the .docx (docx.ts): single column, Letter paper,
 * 0.75" margins, ALL-CAPS section headers over a hairline rule, dates flush
 * right, bullets with a hanging indent. Real text throughout, so ATS parsers
 * read it; Weavio's own resume reader round-trips it (see the tests).
 *
 * pdf-lib, pure JavaScript: runs on Vercel's Node runtime and in the browser.
 * The standard PDF fonts (Helvetica) need no embedded file but only cover the
 * WinAnsi character set, so anything outside it is mapped to the nearest
 * equivalent (`≥` to `>=`, accents stripped where that leaves a known letter)
 * or `?`, never an exception halfway through a resume.
 */

import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import type { TailorContent } from '@/lib/resume/tailor';
import { withoutGaps } from './gaps';

export const PDF_MIME = 'application/pdf';

/** US Letter, in points. */
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
/** 0.75", the .docx margins. */
const MARGIN = 54;
const TEXT_WIDTH = PAGE_WIDTH - 2 * MARGIN;
const LINE_HEIGHT = 1.25;

const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.33, 0.33, 0.33);
const RULE = rgb(0.6, 0.6, 0.6);

// Sizes in points, from the .docx half-point sizes (20 = 10pt).
const BODY = 10;
const SMALL = 9.5;
const HEADING = 9;
const NAME = 14;
const CONTACT = 9;

/** Close equivalents for common characters outside WinAnsi. */
const REPLACEMENTS: Record<string, string> = {
  '≥': '>=',
  '≤': '<=',
  '→': '->',
  '←': '<-',
  '↑': '^',
  '≈': '~',
  '\u2011': '-',
  '\u2012': '-',
  '\u2212': '-',
  '\u00a0': ' ',
  '\u2009': ' ',
  '\u202f': ' ',
  '\u200b': '',
  '\ufeff': '',
  Ł: 'L',
  ł: 'l',
  Đ: 'D',
  đ: 'd',
  ı: 'i',
};

type Safe = (text: string) => string;

function makeSafe(font: PDFFont): Safe {
  const supported = new Set(font.getCharacterSet());
  const ok = (s: string) => [...s].every((c) => supported.has(c.codePointAt(0) ?? -1));
  return (text) => {
    let out = '';
    for (const ch of text.normalize('NFC').replace(/[\t\r]/g, ' ')) {
      if (supported.has(ch.codePointAt(0) ?? -1)) out += ch;
      else if (ch in REPLACEMENTS) out += REPLACEMENTS[ch];
      else {
        const stripped = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
        out += stripped && ok(stripped) ? stripped : '?';
      }
    }
    return out;
  };
}

interface Run {
  text: string;
  font: PDFFont;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}

/** Lays text down the page top to bottom, starting a new page when one fills. */
class Writer {
  private page: PDFPage;
  private y = PAGE_HEIGHT - MARGIN;

  constructor(
    private readonly doc: PDFDocument,
    readonly fonts: Fonts,
    readonly safe: Safe,
  ) {
    this.page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  }

  /** Room for `height` more points on this page, or a fresh page. */
  ensure(height: number) {
    if (this.y - height < MARGIN) {
      this.page = this.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      this.y = PAGE_HEIGHT - MARGIN;
    }
  }

  gap(points: number) {
    this.y -= points;
  }

  private draw(text: string, x: number, size: number, font: PDFFont, color = INK) {
    if (text) this.page.drawText(text, { x, y: this.y - size, size, font, color });
  }

  /** One line, centred. */
  centered(text: string, size: number, font: PDFFont, color = INK) {
    const line = this.safe(text);
    const width = font.widthOfTextAtSize(line, size);
    this.ensure(size * LINE_HEIGHT);
    this.draw(line, MARGIN + Math.max(0, (TEXT_WIDTH - width) / 2), size, font, color);
    this.y -= size * LINE_HEIGHT;
  }

  /**
   * Runs of mixed fonts, word-wrapped to the text width. `indent` shifts every
   * line; `hanging` is drawn at the indent on the first line only (a bullet).
   */
  wrapped(runs: Run[], size: number, opts: { indent?: number; hanging?: string; color?: typeof INK } = {}) {
    const { indent = 0, hanging, color = INK } = opts;
    const left = MARGIN + indent;
    const width = TEXT_WIDTH - indent;

    type Word = { text: string; font: PDFFont };
    const words: Word[] = [];
    for (const run of runs) {
      const text = this.safe(run.text);
      for (const piece of text.split(/(\s+)/)) {
        if (piece === '') continue;
        words.push({ text: /^\s+$/.test(piece) ? ' ' : piece, font: run.font });
      }
    }

    const lines: Word[][] = [];
    let line: Word[] = [];
    let lineWidth = 0;
    for (const word of words) {
      const w = word.font.widthOfTextAtSize(word.text, size);
      if (word.text === ' ') {
        if (line.length) {
          line.push(word);
          lineWidth += w;
        }
        continue;
      }
      if (lineWidth + w > width && line.length) {
        while (line.length && line[line.length - 1].text === ' ') line.pop();
        lines.push(line);
        line = [];
        lineWidth = 0;
      }
      // A single word wider than the line (a long URL): break it by characters.
      if (w > width) {
        let chunk = '';
        for (const ch of word.text) {
          if (word.font.widthOfTextAtSize(chunk + ch, size) > width && chunk) {
            lines.push([{ text: chunk, font: word.font }]);
            chunk = '';
          }
          chunk += ch;
        }
        line = [{ text: chunk, font: word.font }];
        lineWidth = word.font.widthOfTextAtSize(chunk, size);
        continue;
      }
      line.push(word);
      lineWidth += w;
    }
    while (line.length && line[line.length - 1].text === ' ') line.pop();
    if (line.length) lines.push(line);

    lines.forEach((words, i) => {
      this.ensure(size * LINE_HEIGHT);
      if (i === 0 && hanging) this.draw(this.safe(hanging), MARGIN, size, this.fonts.regular, color);
      let x = left;
      for (const word of words) {
        this.draw(word.text, x, size, word.font, color);
        x += word.font.widthOfTextAtSize(word.text, size);
      }
      this.y -= size * LINE_HEIGHT;
    });
  }

  /**
   * Text on the left and text flush right on the same line (role and dates).
   * The left side wraps if it would run into the right.
   */
  leftRight(left: Run, right: Run, size: number, color = INK) {
    const rightText = this.safe(right.text);
    const rightWidth = right.font.widthOfTextAtSize(rightText, size);
    this.ensure(size * LINE_HEIGHT);
    this.draw(rightText, MARGIN + TEXT_WIDTH - rightWidth, size, right.font, color);

    const room = TEXT_WIDTH - rightWidth - 12;
    const leftText = this.safe(left.text);
    if (left.font.widthOfTextAtSize(leftText, size) <= room) {
      this.draw(leftText, MARGIN, size, left.font, color);
      this.y -= size * LINE_HEIGHT;
      return;
    }
    // Too long to share the line: wrap it, keeping clear of the right text.
    let line = '';
    let first = true;
    const flush = () => {
      if (!first) this.ensure(size * LINE_HEIGHT);
      this.draw(line, MARGIN, size, left.font, color);
      this.y -= size * LINE_HEIGHT;
      first = false;
      line = '';
    };
    for (const word of leftText.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      const limit = first ? room : TEXT_WIDTH;
      if (left.font.widthOfTextAtSize(next, size) > limit && line) {
        flush();
        line = word;
      } else {
        line = next;
      }
    }
    if (line) flush();
  }

  /** ALL-CAPS bold heading over a hairline rule, like the .docx. */
  sectionHeader(title: string) {
    this.gap(14);
    this.ensure(HEADING * LINE_HEIGHT + 4 + BODY * LINE_HEIGHT * 2);
    this.draw(this.safe(title.toUpperCase()), MARGIN, HEADING, this.fonts.bold);
    this.y -= HEADING * LINE_HEIGHT;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y + 1 },
      end: { x: MARGIN + TEXT_WIDTH, y: this.y + 1 },
      thickness: 0.5,
      color: RULE,
    });
    this.gap(4);
  }
}

function stripBulletMark(bullet: string): string {
  const trimmed = bullet.trimStart();
  return /^[•\-–]/.test(trimmed) ? trimmed.slice(1).trimStart() : bullet;
}

export async function buildResumePdf(tailored: TailorContent): Promise<Uint8Array> {
  // [GAP] bullets are notes for the user, never resume lines (see gaps.ts).
  const content = withoutGaps(tailored);
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  const w = new Writer(doc, fonts, makeSafe(fonts.regular));
  const { regular, bold } = fonts;

  const hdr = content.header;
  if (hdr?.name) {
    w.centered(hdr.name, NAME, bold);
    w.gap(1);
    const contact = [hdr.email, hdr.phone, hdr.linkedin, hdr.location].filter((x): x is string => Boolean(x));
    if (contact.length) w.centered(contact.join(' · '), CONTACT, regular, MUTED);
    w.gap(4);
  }

  const hasStructured = content.summary || content.experience?.length || content.education?.length;

  if (hasStructured) {
    if (content.summary) {
      w.sectionHeader('Summary');
      w.wrapped([{ text: content.summary, font: regular }], BODY);
    }

    if (content.experience?.length) {
      w.sectionHeader('Experience');
      for (const role of content.experience) {
        w.gap(7);
        // Keep a role's heading with at least its first bullet.
        w.ensure(BODY * LINE_HEIGHT * 3);
        w.leftRight({ text: role.role, font: bold }, { text: role.dates, font: regular }, BODY);
        w.leftRight({ text: role.org, font: regular }, { text: role.location, font: regular }, SMALL, MUTED);
        w.gap(2.5);
        for (const bullet of role.bullets) {
          w.wrapped([{ text: stripBulletMark(bullet), font: regular }], BODY, { indent: 10, hanging: '•' });
          w.gap(2);
        }
      }
    }

    if (content.education?.length) {
      w.sectionHeader('Education');
      for (const ed of content.education) {
        w.gap(5);
        w.ensure(BODY * LINE_HEIGHT * 2);
        w.leftRight({ text: ed.degree, font: bold }, { text: ed.dates, font: regular }, BODY);
        w.leftRight({ text: ed.school, font: regular }, { text: ed.location ?? '', font: regular }, SMALL, MUTED);
      }
    }

    if (content.skills?.length) {
      w.sectionHeader('Additional Information');
      for (const group of content.skills) {
        w.wrapped(
          [
            { text: `${group.label}: `, font: bold },
            { text: group.text, font: regular },
          ],
          BODY,
        );
        w.gap(2);
      }
    }
  } else if (content.body) {
    // Cover letter: its paragraphs as written.
    for (const line of content.body.split('\n').map((l) => l.trim())) {
      if (line) w.wrapped([{ text: line, font: regular }], BODY);
      w.gap(line ? 3 : 1);
    }
  } else {
    // Last resort, as the .docx does: the raw text, ALL-CAPS lines as headings.
    for (const line of (content.raw ?? '').split('\n').map((l) => l.trim()).filter(Boolean)) {
      if (/^[A-Z][A-Z\s&/–\-]{3,}$/.test(line)) {
        w.gap(12);
        w.wrapped([{ text: line, font: bold }], 11);
        w.gap(3);
      } else {
        w.wrapped([{ text: line, font: regular }], BODY);
        w.gap(3);
      }
    }
  }

  const name = hdr?.name?.trim();
  doc.setTitle(name ? `${name}, resume` : 'Resume');
  if (name) doc.setAuthor(name);
  doc.setCreator('Weavio');
  doc.setProducer('Weavio');

  return doc.save();
}
