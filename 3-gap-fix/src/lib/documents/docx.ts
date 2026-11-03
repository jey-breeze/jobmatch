/**
 * A tailored résumé or cover letter (`TailorContent`) as a .docx file.
 *
 * Moved unchanged from the Resume Studio's client component so the browser
 * download and the extension's tailor route (extension plan Step 2.3) build
 * the same file. Hand-rolled WordprocessingML zipped with jszip: no DOM, so it
 * runs in the browser and in Node alike. Single column, Arial, Letter paper,
 * standard section headers: the layout ATS parsers read reliably.
 */

import JSZip from 'jszip';
import type { TailorContent } from '@/lib/resume/tailor';
import { withoutGaps } from './gaps';

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function buildResumeDocx(tailored: TailorContent): Promise<Uint8Array> {
  // [GAP] bullets are notes for the user, never résumé lines (see gaps.ts).
  const content = withoutGaps(tailored);
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Letter paper is 12240 twips wide; the page margins (sectPr below) are 1080
  // twips (0.75") each side, so the text is 10080 twips wide. This sets the
  // flush-right tab stop for dates. It was 9360 (1" margins), which left every
  // date half an inch short of the right margin.
  const MARGIN = 1080;
  const TEXT_WIDTH = 12240 - 2 * MARGIN;

  /** One run of text with optional bold/size. */
  const run = (text: string, opts: { bold?: boolean; sz?: number } = {}) => {
    const { bold = false, sz = 20 } = opts;
    const rpr = `<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>${bold ? '<w:b/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`;
    return `<w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
  };

  /** A tab character as its own run (used with a right-aligned tab stop). */
  const tabRun = () =>
    `<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:tab/></w:r>`;

  /**
   * One paragraph containing pre-built run XML.
   * Pass rightTab=true to add a flush-right tab stop at the text-width edge.
   */
  const para = (
    runs: string,
    opts: { center?: boolean; before?: number; after?: number; rightTab?: boolean } = {},
  ) => {
    const { center = false, before = 0, after = 80, rightTab = false } = opts;
    const jc   = center ? '<w:jc w:val="center"/>' : '<w:jc w:val="both"/>';
    const tabs = rightTab
      ? `<w:tabs><w:tab w:val="right" w:pos="${TEXT_WIDTH}"/></w:tabs>`
      : '';
    // WordprocessingML fixes the order of paragraph properties (tabs, then
    // spacing, then jc); readers that validate it ignore a tab stop placed
    // after jc, which left every date beside its title instead of flush right.
    return (
      `<w:p><w:pPr>${tabs}<w:spacing w:before="${before}" w:after="${after}"/>${jc}</w:pPr>${runs}</w:p>`
    );
  };

  /** Section header: ALL-CAPS small bold text with a hairline rule below. */
  const sectionHeader = (title: string) => {
    const pBdr = `<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="999999"/></w:pBdr>`;
    const rpr  = `<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:b/><w:sz w:val="18"/><w:szCs w:val="18"/>`;
    return (
      `<w:p><w:pPr>${pBdr}<w:spacing w:before="280" w:after="60"/><w:jc w:val="both"/></w:pPr>` +
      `<w:r><w:rPr>${rpr}</w:rPr><w:t>${esc(title.toUpperCase())}</w:t></w:r></w:p>`
    );
  };

  let bodyXml = '';

  // ── Candidate header ──────────────────────────────────────────────────────
  const hdr = content.header;
  if (hdr?.name) {
    bodyXml += para(run(hdr.name, { bold: true, sz: 28 }), { center: true, after: 40 });
    const contactParts = [hdr.email, hdr.phone, hdr.linkedin, hdr.location].filter(
      (x): x is string => Boolean(x),
    );
    if (contactParts.length > 0) {
      bodyXml += para(run(contactParts.join(' · '), { sz: 18 }), { center: true, after: 180 });
    }
  }

  const hasStructured = content.summary || content.experience?.length || content.education?.length;

  if (hasStructured) {
    // ── Summary ─────────────────────────────────────────────────────────────
    if (content.summary) {
      bodyXml += sectionHeader('Summary');
      bodyXml += para(run(content.summary), { after: 60 });
    }

    // ── Experience ───────────────────────────────────────────────────────────
    if (content.experience?.length) {
      bodyXml += sectionHeader('Experience');
      for (const role of content.experience) {
        bodyXml += para(
          run(role.role, { bold: true }) + tabRun() + run(role.dates),
          { rightTab: true, before: 140, after: 20 },
        );
        bodyXml += para(
          run(role.org, { sz: 19 }) + tabRun() + run(role.location, { sz: 19 }),
          { rightTab: true, after: 50 },
        );
        for (const bullet of role.bullets) {
          const text = /^[•\-–]/.test(bullet.trimStart())
            ? bullet.trimStart().slice(1).trimStart()
            : bullet;
          bodyXml += para(run('• ' + text), { after: 40 });
        }
      }
    }

    // ── Education ────────────────────────────────────────────────────────────
    if (content.education?.length) {
      bodyXml += sectionHeader('Education');
      for (const ed of content.education) {
        bodyXml += para(
          run(ed.degree, { bold: true }) + tabRun() + run(ed.dates),
          { rightTab: true, before: 100, after: 20 },
        );
        bodyXml += para(
          run(ed.school, { sz: 19 }) + tabRun() + run(ed.location ?? '', { sz: 19 }),
          { rightTab: true, after: 60 },
        );
      }
    }

    // ── Skills ───────────────────────────────────────────────────────────────
    if (content.skills?.length) {
      bodyXml += sectionHeader('Additional Information');
      for (const group of content.skills) {
        bodyXml += para(
          run(group.label + ': ', { bold: true }) + run(group.text),
          { after: 40 },
        );
      }
    }
  } else if (content.body) {
    // Cover letter — render body prose line by line
    const lines = content.body.split('\n').map((l) => l.trim());
    for (const line of lines) {
      bodyXml += para(run(line || ' '), { after: line ? 60 : 20 });
    }
  } else {
    // Last-resort: raw text fallback
    const lines = (content.raw ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const isSxHdr = /^[A-Z][A-Z\s&/–\-]{3,}$/.test(line);
      bodyXml += isSxHdr
        ? para(run(line, { bold: true, sz: 22 }), { before: 240, after: 80 })
        : para(run(line), { after: 60 });
    }
  }

  // ── Assemble OOXML files ─────────────────────────────────────────────────
  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:body>${bodyXml}` +
    `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/>` +
    `<w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}"/></w:sectPr>` +
    `</w:body></w:document>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `</Types>`;

  const packageRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;

  const wordRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', packageRels);
  zip.file('word/document.xml', documentXml);
  zip.file('word/_rels/document.xml.rels', wordRels);

  return zip.generateAsync({ type: 'uint8array', mimeType: DOCX_MIME });
}
