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
