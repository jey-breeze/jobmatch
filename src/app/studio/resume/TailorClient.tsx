'use client';

import { useTransition, useState } from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui';
import { tailorResume, generateCoverLetters, refineBullets } from './actions';
import type {
  TailorMode,
  TailorContent,
  TailorExperience,
  TailorHeader,
  CoverLetterStyle,
  CoverLetterOutput,
  BulletStyle,
} from './actions';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

interface JobSummary {
  jobId:     string;
  title:     string;
  company:   string;
  location:  string | null;
  score:     number | null;
  synopsis:  string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// SCORE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function scoreClass(score: number) {
  if (score >= 70) return 'text-success';
  if (score >= 50) return 'text-warning-ink';
  return 'text-danger';
}

function scoreBgClass(score: number) {
  if (score >= 70) return 'bg-ok-bg border-success/30';
  if (score >= 50) return 'bg-warn-bg border-warn-line';
  return 'bg-bad-bg border-bad-line';
}

// ─────────────────────────────────────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────────────────────────────────────

function ScoreBadge({ label, score, max }: { label: string; score: number; max: number }) {
  return (
    <div
      className={cx(
        'flex flex-col items-center justify-center rounded-xl border px-5 py-3',
        scoreBgClass(score),
      )}
    >
      <span className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
        {label}
      </span>
      <span className={cx('text-2xl font-bold tabular-nums', scoreClass(score))}>
        {score}
        <span className="text-sm font-normal text-muted">/{max}</span>
      </span>
    </div>
  );
}

function KeywordChip({ word, matched }: { word: string; matched: boolean }) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium',
        matched
          ? 'border-success/30 bg-ok-bg text-success'
          : 'border-danger/30 bg-bad-bg text-danger',
      )}
    >
      <span aria-hidden className="mr-1 text-[10px]">
        {matched ? '✓' : '✕'}
      </span>
      {word}
    </span>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <h3 className="mb-2 border-b border-border pb-1 text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
      {title}
    </h3>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CANDIDATE HEADER
// ─────────────────────────────────────────────────────────────────────────────

function CandidateHeader({ header }: { header: TailorHeader }) {
  const contactParts = [
    header.email,
    header.phone,
    header.linkedin,
    header.location,
  ].filter(Boolean);

  return (
    <div className="mb-5 border-b border-border pb-4 text-center">
      <p className="text-[17px] font-bold tracking-wide text-foreground">{header.name}</p>
      {contactParts.length > 0 && (
        <p className="mt-1 text-[11.5px] text-muted">
          {contactParts.join(' · ')}
        </p>
      )}
    </div>
  );
}

/**
 * Stanford GSB resume preview — structured content only, no raw text.
 * Falls back to a <pre> of raw text when structured fields are absent.
 */
function ResumePreview({ content }: { content: TailorContent }) {
  const hasStructured =
    content.summary || content.experience?.length || content.education?.length;

  if (!hasStructured && content.body) {
    return (
      <div className="text-[13.5px] leading-relaxed text-foreground whitespace-pre-wrap">
        {content.header && <CandidateHeader header={content.header} />}
        {content.body}
      </div>
    );
  }

  if (!hasStructured) {
    return (
      <pre className="text-[12px] leading-relaxed text-foreground whitespace-pre-wrap font-sans">
        {content.raw}
      </pre>
    );
  }

  return (
    <div className="space-y-4 text-[13.5px] leading-relaxed text-foreground font-serif">
      {content.header && <CandidateHeader header={content.header} />}
      {content.summary && (
        <section>
          <SectionHeader title="Professional Summary" />
          <p>{content.summary}</p>
        </section>
      )}

      {content.experience?.length ? (
        <section>
          <SectionHeader title="Professional Experience" />
          <div className="space-y-4">
            {content.experience.map((role, i) => (
              <div key={i}>
                <div className="flex items-baseline justify-between">
                  <span className="font-bold">{role.role}</span>
                  <span className="text-[12px] text-muted">{role.dates}</span>
                </div>
                <div className="flex items-baseline justify-between text-[12px] text-muted mb-1">
                  <span>{role.org}</span>
                  <span>{role.location}</span>
                </div>
                <ul className="space-y-0.5 list-disc list-inside">
                  {role.bullets.map((b, j) => (
                    <li key={j}>{b}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {content.education?.length ? (
        <section>
          <SectionHeader title="Education" />
          <div className="space-y-2">
            {content.education.map((ed, i) => (
              <div key={i} className="flex items-baseline justify-between">
                <div>
                  <span className="font-medium">{ed.degree}</span>
                  <span className="text-muted"> · {ed.school}</span>
                </div>
                <span className="text-[12px] text-muted">{ed.dates}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {content.skills?.length ? (
        <section>
          <SectionHeader title="Core Competencies & Skills" />
          <div className="space-y-0.5">
            {content.skills.map((group, i) => (
              <p key={i}>
                <span className="font-medium">{group.label}: </span>
                {group.text}
              </p>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DOWNLOAD .DOCX
// ─────────────────────────────────────────────────────────────────────────────

async function downloadDocx(content: TailorContent, filename: string) {
  const JSZip = (await import('jszip')).default;

  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // Letter paper: 12240 twips wide. 1" (1440 twip) margins each side → 9360 twip text width.
  const TEXT_WIDTH = 9360;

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
    return (
      `<w:p><w:pPr>${jc}<w:spacing w:before="${before}" w:after="${after}"/>${tabs}</w:pPr>${runs}</w:p>`
    );
  };

  /** Section header: ALL-CAPS small bold text with a hairline rule below. */
  const sectionHeader = (title: string) => {
    const pBdr = `<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="999999"/></w:pBdr>`;
    const rpr  = `<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:b/><w:sz w:val="18"/><w:szCs w:val="18"/>`;
    return (
      `<w:p><w:pPr><w:jc w:val="both"/><w:spacing w:before="280" w:after="60"/>${pBdr}</w:pPr>` +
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
    `<w:sectPr><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>` +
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

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  const url = URL.createObjectURL(blob);
  const a   = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

// ─────────────────────────────────────────────────────────────────────────────
// COVER LETTER BUILDER
// ─────────────────────────────────────────────────────────────────────────────

const COVER_LETTER_STYLES: { key: CoverLetterStyle; label: string; desc: string; detail: string }[] = [
  {
    key:    'concise',
    label:  'Concise',
    desc:   '150–200 words · Problem-Solution',
    detail: 'Opens with the company\'s challenge, presents your proof point as the direct answer. Built for hiring managers who skim. No warm-up, no filler.',
  },
  {
    key:    'standard',
    label:  'Standard',
    desc:   '290–330 words · Full Narrative',
    detail: 'Company-specific opener, skills connection with a concrete proof point, a genuine "why this company" paragraph, closing CTA. The balanced, complete version — the one most candidates would submit.',
  },
  {
    key:    'assertive',
    label:  'Assertive',
    desc:   '240–270 words · Company Need First',
    detail: 'Leads with the company\'s stated need from the posting — not your credentials. Presents you as the specific answer. Direct and confident without superlatives.',
  },
];

function CoverLetterBuilder({ job }: { job: JobSummary }) {
  const [activeStyle, setActiveStyle] = useState<CoverLetterStyle>('standard');
  const [output,      setOutput]      = useState<CoverLetterOutput | null>(null);
  const [error,       setError]       = useState<string | null>(null);
  const [isPending,   start]          = useTransition();

  function handleGenerate() {
    setError(null);
    setOutput(null);
    start(async () => {
      const result = await generateCoverLetters(job.jobId);
      if ('error' in result) {
        setError(result.error);
      } else {
        setOutput(result.output);
      }
    });
  }

  const activeVariant = output?.variants.find((v) => v.style === activeStyle) ?? output?.variants[0] ?? null;

  function handleDownload() {
    if (!activeVariant || !output) return;
    const content: TailorContent = {
      header:           output.header,
      body:             activeVariant.body,
      raw:              activeVariant.body,
      ats_score:        0,
      human_score:      0,
      keywords_matched: output.keywords_matched,
      keywords_missing: output.keywords_missing,
      gap_analysis:     [],
    };
    const slug = `${job.company.replace(/\s+/g, '_')}_${job.title.replace(/\s+/g, '_')}`;
    void downloadDocx(content, `${slug}_CoverLetter_${activeVariant.styleLabel}.docx`);
  }

  return (
    <div className="space-y-5">
      {/* Generate button panel */}
      <div className="rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-semibold text-foreground">Cover Letter Builder</p>
            <p className="text-[12.5px] text-muted">
              Generates three style variants simultaneously — pick the one that fits
            </p>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={handleGenerate}
            className="sm:ml-auto flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-2 text-sm font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px active:brightness-95 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {isPending ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                Generating…
              </>
            ) : (
              <>✦ Generate Cover Letters</>
            )}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <p className="rounded-xl border border-danger/30 bg-bad-bg px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {/* Output */}
      {output && (
        <>
          {/* Style tabs + download */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex rounded-lg border border-border bg-background p-0.5 gap-0.5">
                {COVER_LETTER_STYLES.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveStyle(tab.key)}
                    className={cx(
                      'flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-120',
                      activeStyle === tab.key
                        ? 'bg-surface text-foreground shadow-sm'
                        : 'text-muted hover:text-foreground',
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              {activeVariant && (
                <span className="text-[12px] text-muted">~{activeVariant.wordCount} words</span>
              )}
              <button
                type="button"
                onClick={handleDownload}
                disabled={!activeVariant}
                className="ml-auto flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition duration-120 hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Download .docx
              </button>
            </div>
            {/* Active style description */}
            {(() => {
              const active = COVER_LETTER_STYLES.find((s) => s.key === activeStyle);
              return active ? (
                <p className="text-[12px] text-muted leading-[1.5] pl-0.5">{active.detail}</p>
              ) : null;
            })()}
          </div>

          {/* Keywords */}
          {(output.keywords_matched.length > 0 || output.keywords_missing.length > 0) && (
            <div className="rounded-2xl border border-border bg-surface p-4">
              <h2 className="mb-3 text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
                Keywords
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {output.keywords_matched.map((kw) => (
                  <KeywordChip key={kw} word={kw} matched />
                ))}
                {output.keywords_missing.map((kw) => (
                  <KeywordChip key={kw} word={kw} matched={false} />
                ))}
              </div>
            </div>
          )}

          {/* Letter preview */}
          {activeVariant && (
            <>
              <div className="rounded-2xl border border-border bg-surface p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
                    {activeVariant.styleLabel} Cover Letter
                  </h2>
                  <span className="text-[11px] text-muted">
                    {COVER_LETTER_STYLES.find((t) => t.key === activeStyle)?.desc}
                  </span>
                </div>
                <div className="text-[13.5px] leading-relaxed text-foreground font-serif">
                  {output.header && <CandidateHeader header={output.header} />}
                  <p className="whitespace-pre-wrap">{activeVariant.body}</p>
                </div>
              </div>
              {/* Personalisation nudge */}
              <div className="flex items-start gap-2.5 rounded-xl border border-border bg-surface px-4 py-3">
                <span className="mt-px shrink-0 text-base" aria-hidden>✏️</span>
                <p className="text-[12.5px] leading-[1.55] text-muted">
                  <strong className="text-foreground">Before you send this</strong> — research shows
                  that hiring managers can tell when a letter hasn't been personalised. Read it through,
                  add a specific detail only you would know, and adjust the voice to sound like yours.
                  Even small edits make a meaningful difference.
                </p>
              </div>
            </>
          )}
        </>
      )}

      {/* Empty state — variant explainer */}
      {!output && !isPending && !error && (
        <div className="rounded-2xl border border-dashed border-border p-6">
          <p className="mb-4 text-center text-sm text-muted">
            Generates <strong className="text-foreground">three style variants</strong> simultaneously — compare and download whichever fits the role.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {COVER_LETTER_STYLES.map((s) => (
              <div key={s.key} className="rounded-xl border border-border bg-surface p-3.5">
                <p className="mb-0.5 text-[12.5px] font-bold text-foreground">{s.label}</p>
                <p className="mb-1.5 text-[11px] font-medium text-muted uppercase tracking-wide">{s.desc}</p>
                <p className="text-[12px] leading-[1.5] text-ink-2">{s.detail}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-center text-[12px] text-muted">Takes about 20 seconds.</p>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// BULLET REFINER
// ─────────────────────────────────────────────────────────────────────────────

const BULLET_STYLES: { key: BulletStyle; label: string; desc: string; detail: string }[] = [
  {
    key:    'metrics',
    label:  'Metrics',
    desc:   'Outcome first',
    detail: 'Leads each bullet with the number or scale, then how you got there. Only uses figures already in your resume.',
  },
  {
    key:    'skills',
    label:  'Skills',
    desc:   'Capability first',
    detail: 'Leads with the tool or method the posting asks for. Strongest for ATS keyword matching.',
  },
  {
    key:    'narrative',
    label:  'Narrative',
    desc:   'Story first',
    detail: 'Shows what you walked into and what changed because of you. Best for leadership and mission-driven roles.',
  },
];

function BulletRefiner({
  job,
  experience,
  onApply,
}: {
  job:        JobSummary;
  experience: TailorExperience[];
  onApply:    (next: TailorExperience[]) => void;
}) {
  const [style,     setStyle]     = useState<BulletStyle>('metrics');
  const [refined,   setRefined]   = useState<string[][] | null>(null);
  // accepted[i][j] === true → use the rewrite for role i, bullet j
  const [accepted,  setAccepted]  = useState<boolean[][]>([]);
  const [error,     setError]     = useState<string | null>(null);
  const [isPending, start]        = useTransition();

  function handleRefine() {
    setError(null);
    setRefined(null);
    start(async () => {
      const result = await refineBullets(job.jobId, style, experience);
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setRefined(result.refined);
      // Default every changed bullet to accepted — the user opts out, not in.
      setAccepted(
        result.refined.map((bullets, i) =>
          bullets.map((b, j) => b !== experience[i]?.bullets[j]),
        ),
      );
    });
  }

  function toggle(i: number, j: number) {
    setAccepted((prev) =>
      prev.map((row, ri) => (ri === i ? row.map((v, bj) => (bj === j ? !v : v)) : row)),
    );
  }

  function setAll(value: boolean) {
    if (!refined) return;
    setAccepted(
      refined.map((bullets, i) =>
        bullets.map((b, j) => value && b !== experience[i]?.bullets[j]),
      ),
    );
  }

  function handleApply() {
    if (!refined) return;
    const next = experience.map((role, i) => ({
      ...role,
      bullets: role.bullets.map((orig, j) =>
        accepted[i]?.[j] ? refined[i]?.[j] ?? orig : orig,
      ),
    }));
    onApply(next);
    setRefined(null);
    setAccepted([]);
  }

  const acceptedCount = accepted.flat().filter(Boolean).length;
  const activeStyle   = BULLET_STYLES.find((s) => s.key === style);

  return (
    <div className="rounded-2xl border border-border bg-surface p-4 space-y-4">
      {/* Header + style picker + button */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm font-semibold text-foreground">Refine Bullets</p>
          <p className="text-[12.5px] text-muted">
            Pick a style once. Every bullet is rewritten, then you review them all together.
          </p>
        </div>
        <div className="sm:ml-auto flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-border bg-background p-0.5 gap-0.5">
            {BULLET_STYLES.map((s) => (
              <button
                key={s.key}
                type="button"
                title={s.desc}
                disabled={isPending}
                onClick={() => setStyle(s.key)}
                className={cx(
                  'flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-120',
                  style === s.key
                    ? 'bg-surface text-foreground shadow-sm'
                    : 'text-muted hover:text-foreground',
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={handleRefine}
            className="flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2 text-[13px] font-semibold text-foreground transition duration-120 hover:bg-surface disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {isPending ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                Refining…
              </>
            ) : (
              <>✦ Refine Bullets</>
            )}
          </button>
        </div>
      </div>

      {activeStyle && !refined && (
        <p className="text-[12px] text-muted leading-[1.5]">{activeStyle.detail}</p>
      )}

      {error && (
        <p className="rounded-xl border border-danger/30 bg-bad-bg px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {/* Review list */}
      {refined && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-[12px] text-muted">
              {acceptedCount} of {accepted.flat().length} bullets will change
            </span>
            <button
              type="button"
              onClick={() => setAll(true)}
              className="ml-auto rounded-md px-2.5 py-1 text-[12px] font-semibold text-muted hover:text-foreground"
            >
              Use all rewrites
            </button>
            <button
              type="button"
              onClick={() => setAll(false)}
              className="rounded-md px-2.5 py-1 text-[12px] font-semibold text-muted hover:text-foreground"
            >
              Keep all originals
            </button>
          </div>

          {experience.map((role, i) => (
            <div key={i} className="space-y-2">
              <p className="text-[12.5px] font-bold text-foreground">
                {role.role}
                {role.org ? <span className="font-normal text-muted"> · {role.org}</span> : null}
              </p>
              {role.bullets.map((orig, j) => {
                const rewrite   = refined[i]?.[j] ?? orig;
                const unchanged = rewrite === orig;
                const useIt     = accepted[i]?.[j] ?? false;
                return (
                  <div
                    key={j}
                    className={cx(
                      'rounded-xl border p-3 text-[13px] leading-[1.5]',
                      unchanged
                        ? 'border-border bg-background'
                        : useIt
                          ? 'border-success/30 bg-ok-bg'
                          : 'border-border bg-background',
                    )}
                  >
                    {unchanged ? (
                      <p className="text-muted">
                        {orig} <span className="text-[11px]">(unchanged)</span>
                      </p>
                    ) : (
                      <>
                        <p className={cx('text-[12px]', useIt ? 'text-muted line-through' : 'text-foreground')}>
                          {orig}
                        </p>
                        <p className={cx('mt-1.5', useIt ? 'text-foreground font-medium' : 'text-muted')}>
                          {rewrite}
                        </p>
                        <div className="mt-2 flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => !useIt && toggle(i, j)}
                            className={cx(
                              'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold',
                              useIt
                                ? 'border-success/40 bg-surface text-success'
                                : 'border-border text-muted hover:text-foreground',
                            )}
                          >
                            Use rewrite
                          </button>
                          <button
                            type="button"
                            onClick={() => useIt && toggle(i, j)}
                            className={cx(
                              'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold',
                              !useIt
                                ? 'border-foreground/30 bg-surface text-foreground'
                                : 'border-border text-muted hover:text-foreground',
                            )}
                          >
                            Keep original
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <button
              type="button"
              onClick={() => { setRefined(null); setAccepted([]); }}
              className="rounded-xl px-4 py-2 text-[13px] font-semibold text-muted hover:text-foreground"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="ml-auto rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-2 text-sm font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              Apply {acceptedCount} {acceptedCount === 1 ? 'change' : 'changes'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RESUME TAILOR PANEL
// ─────────────────────────────────────────────────────────────────────────────

const MODES: { key: TailorMode; label: string; desc: string }[] = [
  { key: 'polish',  label: 'Quick Polish', desc: 'Light keyword tuning, preserve voice'  },
  { key: 'rewrite', label: 'Full Rewrite', desc: 'Stanford OCS, fully restructured'      },
];

function ResumeTailor({ job }: { job: JobSummary }) {
  const [mode,      setMode]    = useState<TailorMode>('rewrite');
  const [content,   setContent] = useState<TailorContent | null>(null);
  const [error,     setError]   = useState<string | null>(null);
  const [isPending, start]      = useTransition();

  function handleTailor() {
    setError(null);
    setContent(null);
    start(async () => {
      const result = await tailorResume(job.jobId, mode);
      if ('error' in result) {
        setError(result.error);
      } else {
        setContent(result.content);
      }
    });
  }

  function handleDownload() {
    if (!content?.raw) return;
    const slug     = `${job.company.replace(/\s+/g, '_')}_${job.title.replace(/\s+/g, '_')}`;
    void downloadDocx(content, `${slug}_Resume.docx`);
  }

  return (
    <div className="space-y-5">
      {/* Mode + Tailor button */}
      <div className="rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {/* Mode pills */}
          <div className="flex rounded-lg border border-border bg-background p-0.5 gap-0.5">
            {MODES.map((opt) => (
              <button
                key={opt.key}
                type="button"
                title={opt.desc}
                onClick={() => setMode(opt.key)}
                className={cx(
                  'flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-120',
                  mode === opt.key
                    ? 'bg-surface text-foreground shadow-sm'
                    : 'text-muted hover:text-foreground',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Tailor button */}
          <button
            type="button"
            disabled={isPending}
            onClick={handleTailor}
            className="sm:ml-auto flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-2 text-sm font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px active:brightness-95 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {isPending ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                Tailoring…
              </>
            ) : (
              <>✦ Tailor with AI</>
            )}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <p className="rounded-xl border border-danger/30 bg-bad-bg px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {/* Output */}
      {content && (
        <>
          {/* Scores + download */}
          <div className="flex flex-wrap items-center gap-3">
            <ScoreBadge label="ATS Match"   score={content.ats_score}   max={100} />
            <ScoreBadge label="Readability" score={content.human_score} max={100} />
            <button
              type="button"
              onClick={handleDownload}
              disabled={!content.raw}
              className="ml-auto flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition duration-120 hover:bg-background disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              Download .docx
            </button>
          </div>

          {/* Keywords */}
          {(content.keywords_matched.length > 0 || content.keywords_missing.length > 0) && (
            <div className="rounded-2xl border border-border bg-surface p-4">
              <h2 className="mb-3 text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
                Keywords
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {content.keywords_matched.map((kw) => (
                  <KeywordChip key={kw} word={kw} matched />
                ))}
                {content.keywords_missing.map((kw) => (
                  <KeywordChip key={kw} word={kw} matched={false} />
                ))}
              </div>
            </div>
          )}

          {/* Gap analysis */}
          {content.gap_analysis.length > 0 && (
            <div className="rounded-2xl border border-border bg-surface p-4">
              <h2 className="mb-3 text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
                Gap Analysis
              </h2>
              <ul className="space-y-2">
                {content.gap_analysis.map((gap, i) => (
                  <li key={i} className="flex gap-2 text-[13.5px]">
                    <span className="mt-[3px] shrink-0 text-warning-ink" aria-hidden>▲</span>
                    {gap}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Bullet refiner — only when the tailor returned structured roles */}
          {content.experience?.some((r) => r.bullets.length > 0) && (
            <BulletRefiner
              job={job}
              experience={content.experience}
              onApply={(next) => setContent({ ...content, experience: next })}
            />
          )}

          {/* Preview */}
          <div className="rounded-2xl border border-border bg-surface p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
                Resume Preview
              </h2>
              <span className="text-[11px] text-muted">Stanford OCS format</span>
            </div>
            <ResumePreview content={content} />
          </div>
        </>
      )}

      {/* Empty state */}
      {!content && !isPending && !error && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-14 text-center">
          <span className="mb-3 text-3xl" aria-hidden>✦</span>
          <p className="text-sm text-muted max-w-xs">
            Choose a mode and click <strong className="text-foreground">Tailor with AI</strong> to
            generate your tailored resume.
          </p>
          <p className="mt-1 text-[12px] text-muted">Takes about 15 seconds.</p>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN CLIENT COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

type TopTab = 'resume' | 'cover_letter';

const TOP_TABS: { key: TopTab; label: string }[] = [
  { key: 'resume',       label: 'Resume Tailor'        },
  { key: 'cover_letter', label: 'Cover Letter Builder' },
];

export function TailorClient({ job }: { job: JobSummary }) {
  const [topTab, setTopTab] = useState<TopTab>('resume');

  return (
    <div className="space-y-5">
      {/* ── Job header ────────────────────────────────────────────────────── */}
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-foreground leading-tight">{job.title}</h1>
          <p className="mt-0.5 text-sm text-muted">
            {job.company}
            {job.location ? ` · ${job.location}` : ''}
          </p>
          {job.synopsis && (
            <p className="mt-2 text-[13px] text-ink-2 leading-[1.55]">{job.synopsis}</p>
          )}
        </div>
        {job.score != null && (
          <div className={cx('shrink-0 rounded-full border px-3 py-1 text-sm font-bold tabular-nums', scoreBgClass(job.score))}>
            <span className={scoreClass(job.score)}>{job.score}</span>
            <span className="font-normal text-muted">/100</span>
          </div>
        )}
      </div>

      {/* ── Top-level tab switcher ────────────────────────────────────────── */}
      <div className="flex rounded-xl border border-border bg-background p-1 gap-1">
        {TOP_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setTopTab(tab.key)}
            className={cx(
              'flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition-colors duration-120',
              topTab === tab.key
                ? 'bg-surface text-foreground shadow-sm'
                : 'text-muted hover:text-foreground',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Tab content ──────────────────────────────────────────────────── */}
      {topTab === 'resume' ? (
        <ResumeTailor job={job} />
      ) : (
        <CoverLetterBuilder job={job} />
      )}

      {/* ── Back link ─────────────────────────────────────────────────────── */}
      <p className="text-[12.5px] text-muted">
        <Link href="/feed" className="font-medium text-accent hover:underline">
          ← Back to feed
        </Link>
      </p>
    </div>
  );
}
