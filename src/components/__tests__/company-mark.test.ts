import { describe, expect, it } from 'vitest';
import { MARK_TINTS, companyInitials, companyTint } from '../company-mark';

describe('companyInitials', () => {
  it('takes the first letter of the first two real words', () => {
    expect(companyInitials('Human Interest')).toBe('HI');
    expect(companyInitials('Open Loop Health')).toBe('OL');
  });

  it('gives a one-word company two letters, not one', () => {
    expect(companyInitials('Squarespace')).toBe('SQ');
    expect(companyInitials('Ramp')).toBe('RA');
  });

  // "Acme Inc" and "Acme" are the same employer; different marks would be a
  // bug, and "AI" for "Acme Inc" is actively misleading.
  it('ignores legal suffixes and articles', () => {
    expect(companyInitials('Acme Inc')).toBe(companyInitials('Acme'));
    expect(companyInitials('Acme Corporation')).toBe('AC');
    // "Company" is stripped like any other suffix, leaving one real word —
    // so this is "BR", not "BC". A judgement call: for the far more common
    // "Acme Company" the suffix is noise, and that case wins on volume.
    expect(companyInitials('The Browser Company')).toBe('BR');
    expect(companyInitials('Vercel, Inc.')).toBe('VE');
  });

  it('handles punctuation and separators', () => {
    expect(companyInitials('Ben & Jerry')).toBe('BJ');
    expect(companyInitials('Hewlett-Packard')).toBe('HP');
    expect(companyInitials('  Stripe  ')).toBe('ST');
  });

  it('restores a suffix rather than leaving a single lopsided letter', () => {
    // Found on real data: stripping "Group" left "O" alone in the box.
    expect(companyInitials('O Group')).toBe('OG');
    expect(companyInitials('X Corp')).toBe('XC');
  });

  it('never returns an empty mark', () => {
    expect(companyInitials('')).toBe('?');
    expect(companyInitials('   ')).toBe('?');
    expect(companyInitials('!!!')).toBe('?');
  });

  it('keeps non-Latin names rather than blanking them', () => {
    expect(companyInitials('楽天')).toBe('楽天');
  });
});

describe('companyTint', () => {
  it('is stable for the same company', () => {
    expect(companyTint('OpenLoop')).toBe(companyTint('OpenLoop'));
  });

  // The mark has to look the same wherever the name is cased differently —
  // job rows and company records do not always agree.
  it('ignores case and surrounding space', () => {
    expect(companyTint('OpenLoop')).toBe(companyTint('  openloop '));
  });

  it('always lands in range', () => {
    for (const n of ['A', 'Squarespace', '楽天', '', 'x'.repeat(500)]) {
      const t = companyTint(n);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThan(MARK_TINTS);
    }
  });

  it('separates similar names instead of colliding them', () => {
    // Summing char codes would give anagrams and near-identical names the
    // same tint; FNV-1a is used precisely to avoid that.
    expect(companyTint('Acme')).not.toBe(companyTint('Acne'));
    expect(companyTint('Stripe')).not.toBe(companyTint('Stripes'));
  });

  it('spreads real company names across the palette', () => {
    const names = [
      'OpenLoop', 'Squarespace', 'Ramp', 'GitLab', 'Discord', 'Huntress',
      'Human Interest', 'Vercel', 'Anthropic', 'Datadog', 'Notion', 'Linear',
      'Figma', 'Stripe', 'Airtable', 'Retool', 'Plaid', 'Brex', 'Rippling',
      'Gusto', 'Webflow', 'Miro', 'Amplitude', 'Segment',
    ];
    const used = new Set(names.map(companyTint));
    // Not a uniformity proof — just that it is not degenerate.
    expect(used.size).toBeGreaterThanOrEqual(MARK_TINTS - 1);
  });
});
