import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractText } from '../extract';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function fixture(name: string): ArrayBuffer {
  const buf = readFileSync(join(__dirname, 'fixtures', name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

describe('extractText — DOCX', () => {
  /**
   * Regression: mammoth's Node build accepts `path`, `buffer` or `file`, NOT
   * `arrayBuffer` (its browser API). Passing an arrayBuffer failed every time
   * with "Could not find file in options", so every DOCX résumé uploaded
   * extracted to nothing and parsed to an empty signal — silently, because a
   * parse failure is recorded on the row rather than surfaced as an error.
   */
  it('reads text out of a real .docx', async () => {
    const text = await extractText(fixture('sample.docx'), DOCX_MIME);
    expect(text).toContain('Jane Doe');
    expect(text).toContain('Senior Product Designer');
    expect(text.length).toBeGreaterThan(20);
  });

  it('does not fail with mammoth’s "could not find file" options error', async () => {
    // The precise failure this fix addresses.
    await expect(extractText(fixture('sample.docx'), DOCX_MIME)).resolves.not.toThrow();
  });

  it('rejects an unsupported file type rather than returning garbage', async () => {
    await expect(extractText(fixture('sample.docx'), 'image/png')).rejects.toThrow(
      /Unsupported resume file type/,
    );
  });
});
