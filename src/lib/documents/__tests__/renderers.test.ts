import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { TailorContent } from '@/lib/resume/tailor';
import { extractText } from '@/lib/resume/extract';
import { buildResumeDocx, DOCX_MIME } from '../docx';
import { buildResumePdf, PDF_MIME } from '../pdf';

const RESUME: TailorContent = {
  header: {
    name: 'Jordan Álvarez',
    email: 'jordan@example.com',
    phone: '(555) 010-2000',
    linkedin: 'linkedin.com/in/jordan-alvarez',
    location: 'Austin, TX',
  },
  summary:
    'Senior FP&A analyst with 7 years across SaaS finance, owning forecasting for a $200M ARR business and building the models leadership plans against.',
  experience: [
    {
      role: 'Senior Financial Analyst',
      org: 'Acme Software (Series C SaaS, 900 employees)',
      dates: 'Mar 2021 – Present',
      location: 'Austin, TX',
      bullets: [
        '• Rebuilt the revenue forecast, cutting variance from 9% to 3% across ≥ 4 product lines',
        'Automated month-end close reporting in SQL and Python, saving 30 hours a month',
      ],
    },
    {
      role: 'Financial Analyst',
      org: 'Globex (Łódź office)',
      dates: 'Jun 2018 – Feb 2021',
      location: 'Remote',
      bullets: ['Modelled pricing scenarios for 3 launches → adopted by the CFO'],
    },
  ],
  education: [{ degree: 'MBA, Finance', school: 'University of Texas', dates: '2018', location: 'Austin, TX' }],
  skills: [{ label: 'Tools', text: 'NetSuite, Adaptive Planning, SQL, Python, Excel' }],
  raw: '',
  ats_score: 80,
  human_score: 75,
  keywords_matched: [],
  keywords_missing: [],
  gap_analysis: [],
};

const flat = (s: string) => s.replace(/\s+/g, ' ');

describe('buildResumeDocx', () => {
  it('builds a Word package Weavio can read back', async () => {
    const bytes = await buildResumeDocx(RESUME);
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files).sort()).toEqual(
      ['[Content_Types].xml', '_rels/', '_rels/.rels', 'word/', 'word/_rels/', 'word/_rels/document.xml.rels', 'word/document.xml'].sort(),
    );

    const text = flat(await extractText(bytes.slice().buffer, DOCX_MIME));
    for (const expected of ['Jordan Álvarez', 'SUMMARY', 'Senior Financial Analyst', 'Mar 2021 – Present', 'Rebuilt the revenue forecast', 'MBA, Finance', 'Tools:']) {
      expect(text).toContain(expected);
    }
    // A leading bullet mark in the source isn't doubled.
    expect(text).not.toContain('• •');
  });

  it('puts the date tab stop at the right margin of a Letter page', async () => {
    const xml = await (await JSZip.loadAsync(await buildResumeDocx(RESUME))).file('word/document.xml')!.async('string');
    expect(xml).toContain('<w:pgSz w:w="12240" w:h="15840"/>');
    expect(xml).toContain('w:left="1080"');
    expect(xml).toContain('<w:tab w:val="right" w:pos="10080"/>');
  });

  it('escapes markup in the content', async () => {
    const xml = await (
      await JSZip.loadAsync(await buildResumeDocx({ ...RESUME, summary: 'Led R&D <budget> planning' }))
    ).file('word/document.xml')!.async('string');
    expect(xml).toContain('Led R&amp;D &lt;budget&gt; planning');
  });
});

describe('buildResumePdf', () => {
  it('builds a Letter-size PDF whose text Weavio can read back in order', async () => {
    const bytes = await buildResumePdf(RESUME);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');

    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(pdf.getTitle()).toBe('Jordan Álvarez, resume');

    const text = flat(await extractText(bytes.slice().buffer, PDF_MIME));
    const order = ['Jordan Álvarez', 'SUMMARY', 'EXPERIENCE', 'Senior Financial Analyst', 'Rebuilt the revenue forecast', 'EDUCATION', 'MBA, Finance', 'ADDITIONAL INFORMATION', 'Tools:'];
    let at = -1;
    for (const expected of order) {
      const next = text.indexOf(expected, at + 1);
      expect(next, `"${expected}" after position ${at}`).toBeGreaterThan(at);
      at = next;
    }
  });

  it('maps characters the standard fonts lack instead of failing', async () => {
    const text = flat(await extractText((await buildResumePdf(RESUME)).slice().buffer, PDF_MIME));
    expect(text).toContain('>= 4 product lines');
    // ó is in the font and stays; Ł and ź are mapped.
    expect(text).toContain('Lódz office');
    expect(text).toContain('-> adopted by the CFO');
    const emoji = await buildResumePdf({ ...RESUME, summary: 'Ships fast 🚀 and 中文 notes' });
    expect(flat(await extractText(emoji.slice().buffer, PDF_MIME))).toContain('Ships fast ? and ?? notes');
  });

  it('wraps long text and flows onto more pages', async () => {
    const long: TailorContent = {
      ...RESUME,
      experience: Array.from({ length: 8 }, (_, i) => ({
        role: `Role ${i + 1} with a deliberately long title that has to wrap before the dates column`,
        org: 'Employer',
        dates: 'Jan 2010 – Dec 2012',
        location: 'Austin, TX',
        bullets: Array.from({ length: 4 }, (_, j) => `Bullet ${j + 1}: ${'measurable outcome '.repeat(12)}`),
      })),
      summary: `${RESUME.summary} https://example.com/${'a'.repeat(200)}`,
    };
    const bytes = await buildResumePdf(long);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
    const text = flat(await extractText(bytes.slice().buffer, PDF_MIME));
    expect(text).toContain('Role 8 with a deliberately long title');
    expect(text).toContain('Bullet 4:');
  });

  it('renders a cover letter body and the raw-text fallback', async () => {
    const letter = await buildResumePdf({ ...RESUME, summary: undefined, experience: [], education: [], body: 'Dear team,\n\nI am applying.' });
    expect(flat(await extractText(letter.slice().buffer, PDF_MIME))).toContain('Dear team, I am applying.');
    const raw = await buildResumePdf({ ...RESUME, header: undefined, summary: undefined, experience: [], education: [], raw: 'EXPERIENCE\nDid things' });
    expect(flat(await extractText(raw.slice().buffer, PDF_MIME))).toContain('EXPERIENCE Did things');
  });
});
