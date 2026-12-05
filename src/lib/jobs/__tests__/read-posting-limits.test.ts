import { describe, expect, it, vi } from 'vitest';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { postingReadSchema, MAX_POSTING_REQUIREMENTS } from '../read-posting';

const structured = vi.fn();
vi.mock('@/lib/llm', () => ({
  isLlmEnabled: () => true,
  structured: (...a: unknown[]) => structured(...a),
}));

const { readPosting } = await import('../read-posting');

const req = (i: number) => ({ label: `Requirement ${i}`, kind: 'domain', area: null, years: null });

describe('posting reads with long requirement lists', () => {
  it('the schema accepts a reply with more than the card shows', () => {
    // This is what used to fail: the SDK parses the reply against the schema,
    // and a ninth requirement broke a .max(8), so the whole read was lost.
    const reply = JSON.stringify({ synopsis: 's', requirements: Array.from({ length: 11 }, (_, i) => req(i)) });
    expect(() => zodOutputFormat(postingReadSchema).parse(reply)).not.toThrow();
  });

  it('keeps only the first eight after parsing', async () => {
    structured.mockResolvedValue({ synopsis: 's', requirements: Array.from({ length: 11 }, (_, i) => req(i)) });
    const result = await readPosting('Program Manager', 'Acme', 'x'.repeat(400));
    expect(result?.requirements).toHaveLength(MAX_POSTING_REQUIREMENTS);
    expect(result?.requirements[0].label).toBe('Requirement 0');
  });
});

describe('posting reads with an area off the list', () => {
  it('keeps the read and treats the unknown area as none', () => {
    // The model sometimes names an area that isn't in EXPERIENCE_AREAS; that
    // used to fail the whole read in production.
    const reply = JSON.stringify({
      synopsis: 's',
      requirements: [
        { label: '3 years in hospitality', kind: 'credential', area: 'hospitality', years: 3 },
        { label: '5 years in finance', kind: 'credential', area: 'finance', years: 5 },
      ],
    });
    const parsed = zodOutputFormat(postingReadSchema).parse(reply) as {
      requirements: { area: string | null; years: number | null }[];
    };
    expect(parsed.requirements.map((r) => r.area)).toEqual([null, 'finance']);
    expect(parsed.requirements[0].years).toBe(3);
  });

  it('still reads a missing area as none', () => {
    const reply = JSON.stringify({ synopsis: 's', requirements: [{ label: 'SQL', kind: 'tool', years: null }] });
    const parsed = zodOutputFormat(postingReadSchema).parse(reply) as { requirements: { area: string | null }[] };
    expect(parsed.requirements[0].area).toBeNull();
  });
});
