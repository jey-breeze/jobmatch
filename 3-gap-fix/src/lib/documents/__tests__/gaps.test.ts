import { describe, expect, it } from 'vitest';
import type { TailorContent } from '@/lib/resume/tailor';
import { extractText } from '@/lib/resume/extract';
import { buildResumeDocx, DOCX_MIME } from '../docx';
import { buildResumePdf, PDF_MIME } from '../pdf';
import { gapText, isGapBullet, withoutGaps } from '../gaps';

const TAILORED: TailorContent = {
  header: { name: 'Jordan Alvarez', email: 'jordan@example.com' },
  summary: 'Program manager with 8 years running veteran services programs.',
  experience: [
    {
      role: 'Program Manager',
      org: 'Community Center',
      dates: 'Jan 2020 – Present',
      location: 'San Francisco, CA',
      bullets: [
        'Ran intake for 1,200 clients a year across four programs',
        '[GAP] Administered Salesforce CRM to track donor relationships',
        '• [GAP] Led SOC 2 compliance audits',
      ],
    },
  ],
  education: [],
  skills: [],
  raw: 'Jordan Alvarez\nPROGRAM MANAGER\nRan intake for 1,200 clients a year\n[GAP] Administered Salesforce CRM',
  ats_score: 70,
  human_score: 70,
  keywords_matched: [],
  keywords_missing: [],
  gap_analysis: ['No Salesforce experience shown'],
};

describe('isGapBullet', () => {
  it('spots the marker, after a bullet character, and in any case', () => {
    expect(isGapBullet('[GAP] Administered Salesforce')).toBe(true);
    expect(isGapBullet('  • [GAP] Led audits')).toBe(true);
    expect(isGapBullet('- [gap]: Led audits')).toBe(true);
    expect(isGapBullet('[ GAP ] Led audits')).toBe(true);
  });

  it('leaves ordinary bullets alone, even ones that mention a gap', () => {
    expect(isGapBullet('Ran intake for 1,200 clients')).toBe(false);
    expect(isGapBullet('Closed a [GAP] in funding by $40K')).toBe(false);
    expect(isGapBullet('Bridged the gap between programs')).toBe(false);
  });
});

describe('gapText', () => {
  it('drops the marker and keeps the words', () => {
    expect(gapText('• [GAP] Led SOC 2 compliance audits')).toBe('Led SOC 2 compliance audits');
  });
});

describe('withoutGaps', () => {
  it('removes gap bullets and gap lines, and keeps everything else', () => {
    const clean = withoutGaps(TAILORED);
    expect(clean.experience?.[0].bullets).toEqual(['Ran intake for 1,200 clients a year across four programs']);
    expect(clean.raw).toBe('Jordan Alvarez\nPROGRAM MANAGER\nRan intake for 1,200 clients a year');
    expect(clean.summary).toBe(TAILORED.summary);
    expect(clean.gap_analysis).toEqual(TAILORED.gap_analysis);
  });

  it('does not change what is shown on screen', () => {
    withoutGaps(TAILORED);
    expect(TAILORED.experience?.[0].bullets).toHaveLength(3);
  });
});

describe('downloads never contain a gap bullet', () => {
  it('in the Word file', async () => {
    const bytes = await buildResumeDocx(TAILORED);
    const text = await extractText(bytes.slice().buffer, DOCX_MIME);
    expect(text).toContain('Ran intake for 1,200 clients');
    expect(text).not.toContain('[GAP]');
    expect(text).not.toContain('Salesforce');
    expect(text).not.toContain('SOC 2');
  });

  it('in the PDF', async () => {
    const bytes = await buildResumePdf(TAILORED);
    const text = await extractText(bytes.slice().buffer, PDF_MIME);
    expect(text).toContain('Ran intake for 1,200 clients');
    expect(text).not.toContain('[GAP]');
    expect(text).not.toContain('Salesforce');
  });

  it('in the plain text fallback, when there is no structured content', async () => {
    const rawOnly: TailorContent = { ...TAILORED, summary: undefined, experience: undefined, education: undefined };
    for (const [bytes, mime] of [
      [await buildResumeDocx(rawOnly), DOCX_MIME],
      [await buildResumePdf(rawOnly), PDF_MIME],
    ] as const) {
      const text = await extractText(bytes.slice().buffer, mime);
      expect(text).toContain('PROGRAM MANAGER');
      expect(text).not.toContain('Salesforce');
    }
  });
});
