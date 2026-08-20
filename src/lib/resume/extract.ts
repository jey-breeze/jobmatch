import { extractText as extractPdfText, getDocumentProxy } from 'unpdf';
import mammoth from 'mammoth';

// Server-side only: PDF.js and mammoth both assume a Node-like environment
// (Buffer/ArrayBuffer processing, no DOM). Only import this module from
// Server Actions / Route Handlers, never from a Client Component.

const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Extracts plain text from an uploaded resume. Server-side only (PDF.js and
 * mammoth both assume a Node-like environment). Throws a clear error for
 * unsupported file types so callers can surface it and mark the resume
 * `parse_status = 'failed'` instead of silently producing garbage.
 */
export async function extractText(bytes: ArrayBuffer, mimeType: string): Promise<string> {
  const type = mimeType.toLowerCase();

  if (type === PDF_MIME || type.includes('pdf')) {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractPdfText(pdf, { mergePages: true });
    return text.trim();
  }

  if (type === DOCX_MIME || type.includes('wordprocessingml')) {
    // mammoth's Node build accepts `path`, `buffer` or `file` — NOT
    // `arrayBuffer`, which is its browser API. Passing an arrayBuffer here
    // failed every time with "Could not find file in options", so every DOCX
    // résumé silently parsed to nothing.
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return value.trim();
  }

  throw new Error(`Unsupported resume file type: ${mimeType}. Upload a PDF or DOCX file.`);
}
