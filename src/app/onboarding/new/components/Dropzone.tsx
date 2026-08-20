'use client';

import { useRef, useState, type DragEvent } from 'react';
import { WeaveMark } from '@/components/WeaveMark';
import { cx } from '@/components/ui';

/**
 * Résumé dropzone for screen 01.
 *
 * Validation runs here, on selection, rather than after an upload round-trip:
 * the handoff's edge-state list calls for an inline error under the dropzone
 * that leaves the dropzone usable, which only works if we reject before
 * committing. The limits mirror `uploadResume` server-side — the client check
 * is for feedback, the server check is the one that counts.
 */

const MAX_BYTES = 10 * 1024 * 1024;
const PDF_MIME = 'application/pdf';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Mirrors `inferMimeType` server-side: trust the extension when the OS lies. */
function isAcceptedFile(file: File): boolean {
  if (file.type === PDF_MIME || file.type === DOCX_MIME) return true;
  const name = file.name.toLowerCase();
  return name.endsWith('.pdf') || name.endsWith('.docx');
}

function validate(file: File): string | null {
  if (!isAcceptedFile(file)) {
    return `${file.name} isn't a PDF or DOCX. Those are the two we can read.`;
  }
  if (file.size > MAX_BYTES) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    return `${file.name} is ${mb} MB — the limit is 10 MB. Try exporting a smaller copy.`;
  }
  if (file.size === 0) {
    return `${file.name} is empty.`;
  }
  return null;
}

export function Dropzone({
  file,
  onSelect,
}: {
  file: File | null;
  onSelect: (file: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function accept(candidate: File | undefined) {
    if (!candidate) return;
    const problem = validate(candidate);
    if (problem) {
      // Keep any previously accepted file — rejecting a bad drop should not
      // discard a good earlier one.
      setError(problem);
      return;
    }
    setError(null);
    onSelect(candidate);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    accept(event.dataTransfer.files?.[0]);
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,application/pdf"
        className="sr-only"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          // Allow re-selecting the same file after an error.
          e.target.value = '';
        }}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        aria-label="Drop your résumé here, or browse your files"
        className={cx(
          'flex w-full flex-col items-center gap-3 rounded-2xl px-[26px] py-[34px] text-center transition-colors duration-150',
          dragging
            ? 'bg-[var(--wv-accent-soft)]'
            : file
              ? 'bg-[var(--wv-accent-soft)]'
              : 'bg-[var(--wv-surface)] hover:bg-[var(--wv-accent-soft)]',
        )}
        style={{
          border: `2px dashed ${
            dragging || file ? 'var(--wv-accent-strong)' : 'rgba(198,93,59,.55)'
          }`,
        }}
      >
        <WeaveMark size={40} className={file ? 'opacity-100' : 'opacity-[0.42]'} />

        {file ? (
          <>
            <span className="text-[17px] font-bold text-[var(--wv-ink)]">{file.name}</span>
            <span className="text-[13.5px] text-[var(--wv-muted)]">
              {(file.size / 1024 / 1024).toFixed(1)} MB ·{' '}
              <span className="font-bold text-[var(--wv-accent-strong)] underline">
                choose a different file
              </span>
            </span>
          </>
        ) : (
          <>
            <span className="text-[17px] font-bold text-[var(--wv-ink)]">
              Drop your résumé here
            </span>
            <span className="text-[13.5px] text-[var(--wv-muted)]">
              or{' '}
              <span className="font-bold text-[var(--wv-accent-strong)] underline">
                browse your files
              </span>{' '}
              · PDF or DOCX, up to 10 MB
            </span>
          </>
        )}
      </button>

      {error ? (
        <p role="alert" className="mt-2 text-[13px] text-[var(--wv-accent-strong)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
