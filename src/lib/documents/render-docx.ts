import 'server-only';

import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  TabStopPosition,
  TabStopType,
  TextRun,
} from 'docx';

import {
  hasStructuredResume,
  SECTION_TITLES,
  type DocMeta,
  type RenderableContent,
} from './render-shared';

// Half-point sizes (docx `size` is in half-points): 20 = 10pt, 22 = 11pt.
const BODY_SIZE = 20;
const HEADER_SIZE = 22;
const NAME_SIZE = 32;

function nameHeading(meta: DocMeta): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 160 },
    children: [
      new TextRun({
        text: (meta.candidateName ?? 'Your Name').toUpperCase(),
        bold: true,
        size: NAME_SIZE,
      }),
    ],
  });
}

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    spacing: { before: 240, after: 80 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 6, space: 1, color: '999999' },
    },
    children: [
      new TextRun({ text: text.toUpperCase(), bold: true, size: HEADER_SIZE }),
    ],
  });
}

function bodyParagraph(text: string): Paragraph {
  return new Paragraph({
    spacing: { after: 80 },
    children: [new TextRun({ text, size: BODY_SIZE })],
  });
}

function resumeChildren(content: RenderableContent, meta: DocMeta): Paragraph[] {
  const out: Paragraph[] = [nameHeading(meta)];

  if (content.summary) {
    out.push(sectionHeading(SECTION_TITLES.summary), bodyParagraph(content.summary));
  }

  if (content.experience?.length) {
    out.push(sectionHeading(SECTION_TITLES.experience));
    for (const role of content.experience) {
      out.push(
        new Paragraph({
          spacing: { before: 80 },
          tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
          children: [
            new TextRun({ text: role.role, bold: true, size: BODY_SIZE }),
            new TextRun({ text: `\t${role.dates}`, size: BODY_SIZE }),
          ],
        }),
        new Paragraph({
          spacing: { after: 40 },
          tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
          children: [
            new TextRun({ text: role.org, italics: true, size: BODY_SIZE }),
            new TextRun({ text: `\t${role.location}`, italics: true, size: BODY_SIZE }),
          ],
        }),
      );
      for (const bullet of role.bullets) {
        out.push(
          new Paragraph({
            indent: { left: 360, hanging: 180 },
            spacing: { after: 20 },
            children: [new TextRun({ text: `•  ${bullet}`, size: BODY_SIZE })],
          }),
        );
      }
    }
  }

  if (content.education?.length) {
    out.push(sectionHeading(SECTION_TITLES.education));
    for (const ed of content.education) {
      out.push(
        new Paragraph({
          spacing: { after: 40 },
          tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
          children: [
            new TextRun({ text: `${ed.degree} · ${ed.school}`, size: BODY_SIZE }),
            new TextRun({ text: `\t${ed.dates}`, size: BODY_SIZE }),
          ],
        }),
      );
    }
  }

  if (content.skills?.length) {
    out.push(sectionHeading(SECTION_TITLES.skills));
    for (const group of content.skills) {
      out.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({ text: `${group.label}: `, bold: true, size: BODY_SIZE }),
            new TextRun({ text: group.text, size: BODY_SIZE }),
          ],
        }),
      );
    }
  }

  return out;
}

function coverLetterChildren(content: RenderableContent, meta: DocMeta): Paragraph[] {
  const out: Paragraph[] = [nameHeading(meta)];
  const text = content.body ?? content.raw ?? '';
  for (const block of text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)) {
    out.push(
      new Paragraph({
        spacing: { after: 160, line: 276 },
        children: [new TextRun({ text: block.replace(/\n/g, ' '), size: BODY_SIZE })],
      }),
    );
  }
  return out;
}

/** Build a Word (.docx) document as a Buffer. */
export async function renderDocx(
  content: RenderableContent,
  meta: DocMeta,
): Promise<Buffer> {
  const children =
    meta.kind === 'cover_letter' || !hasStructuredResume(content)
      ? coverLetterChildren(content, meta)
      : resumeChildren(content, meta);

  const doc = new Document({
    styles: { default: { document: { run: { font: 'Arial', size: BODY_SIZE } } } },
    sections: [
      {
        properties: {
          page: { margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
