'use client';

import { useTransition, useState } from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui';
import { tailoredResumeFilename } from '@/lib/documents/filename';
import { gapText, isGapBullet } from '@/lib/documents/gaps';
import type { SavedLetter } from '@/app/studio/cover-letter/saved-letters';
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
 * A [GAP] bullet shown as what it is: a note that the posting asks for
 * something the résumé doesn't show. Never a résumé line, and never in the
 * download (docx.ts and pdf.ts strip it; see lib/documents/gaps.ts).
 */
function GapNote({ text, as = 'li' }: { text: string; as?: 'li' | 'div' }) {
  const Tag = as;
  return (
    <Tag className="my-1 list-none rounded-md border border-warn-line bg-warn-bg px-2.5 py-1.5 text-[12px] text-warn-ink">
      <span className="font-semibold">Not on your résumé: </span>
      {text}
      <span className="mt-0.5 block text-[11px] opacity-80">
        This job asks for it. It isn&apos;t in your download. Add it to your own résumé only if it&apos;s true.
      </span>
    </Tag>
  );
}

/**
 * Stanford GSB resume preview — structured content only, no raw text.
 * Falls back to the raw text, line by line, when structured fields are absent.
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
      <div className="text-[12px] leading-relaxed text-foreground whitespace-pre-wrap font-sans">
        {(content.raw ?? '').split('\n').map((line, i) =>
          isGapBullet(line) ? (
            <GapNote key={i} text={gapText(line)} as="div" />
          ) : (
            <div key={i}>{line || ' '}</div>
          ),
        )}
      </div>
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
                  {role.bullets.map((b, j) =>
                    isGapBullet(b) ? (
                      <GapNote key={j} text={gapText(b)} />
                    ) : (
                      <li key={j}>{b}</li>
                    ),
                  )}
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
  // The .docx layout lives in src/lib/documents/docx.ts, shared with the
  // browser extension (which also builds a PDF, documents/pdf.ts). Change the
  // layout there. Loaded on click, so jszip stays out of the initial bundle.
  const { buildResumeDocx, DOCX_MIME } = await import('@/lib/documents/docx');
  const bytes = await buildResumeDocx(content);
  const blob = new Blob([new Uint8Array(bytes)], { type: DOCX_MIME });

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

/** "Nov 2, 7:50 PM" in the viewer's own time zone. */
function savedLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? 'Saved'
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function CoverLetterBuilder({ job, saved }: { job: JobSummary; saved: SavedLetter[] }) {
  const [activeStyle, setActiveStyle] = useState<CoverLetterStyle>('standard');
  // Opens on the latest letters written for this job. They were always saved
  // but never read back, so a refresh used to lose them.
  const [letters,     setLetters]     = useState<SavedLetter[]>(saved);
  const [selectedId,  setSelectedId]  = useState<string | null>(saved[0]?.id ?? null);
  const [error,       setError]       = useState<string | null>(null);
  const [isPending,   start]          = useTransition();

  const output: CoverLetterOutput | null =
    letters.find((l) => l.id === selectedId)?.output ?? letters[0]?.output ?? null;

  function handleGenerate() {
    setError(null);
    start(async () => {
      const result = await generateCoverLetters(job.jobId);
      if ('error' in result) {
        setError(result.error);
      } else {
        const fresh: SavedLetter = {
          id: result.documentId ?? `unsaved-${Date.now()}`,
          createdAt: new Date().toISOString(),
          output: result.output,
        };
        setLetters((prev) => [fresh, ...prev]);
        setSelectedId(fresh.id);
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
        <div className="flex flex-col gap-3">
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
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-3.5 text-[15px] font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px active:brightness-95 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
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
              <>✦ {letters.length > 0 ? 'Write new cover letters' : 'Generate Cover Letters'}</>
            )}
          </button>
          {letters.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
              <span>{letters.length > 1 ? 'Your saved letters:' : 'Saved'}</span>
              {letters.length > 1 ? (
                letters.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setSelectedId(l.id)}
                    aria-pressed={l.id === (selectedId ?? letters[0]?.id)}
                    className={cx(
                      'rounded-md border px-2 py-0.5 font-semibold transition-colors duration-120',
                      l.id === (selectedId ?? letters[0]?.id)
                        ? 'border-accent bg-accent-soft text-foreground'
                        : 'border-border text-muted hover:text-foreground',
                    )}
                  >
                    {savedLabel(l.createdAt)}
                  </button>
                ))
              ) : (
                <span className="font-semibold text-foreground">{savedLabel(letters[0].createdAt)}</span>
              )}
            </div>
          ) : null}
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
                  that hiring managers can tell when a letter hasn&rsquo;t been personalised. Read it through,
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
    // Same name the extension gives it (JesseBriggsNSept26.docx), in this
    // browser's own month.
    void downloadDocx(
      content,
      tailoredResumeFilename({ name: content.header?.name, company: job.company, format: 'docx', date: new Date() }),
    );
  }

  return (
    <div className="space-y-5">
      {/* Mode + Tailor button */}
      <div className="rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-col gap-3">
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

          {/* Tailor button: the page's one big action, full width. */}
          <button
            type="button"
            disabled={isPending}
            onClick={handleTailor}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-3.5 text-[15px] font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px active:brightness-95 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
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
              <>✦ Tailor my resume for this job</>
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
            Choose a mode, then <strong className="text-foreground">Tailor my resume for this job</strong>.
            Your original resume isn’t changed.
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

/** The job the tool is working on: title, employer, synopsis, score. */
function JobHeader({ job }: { job: JobSummary }) {
  return (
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
  );
}

function BackToFeed() {
  return (
    <p className="text-[12.5px] text-muted">
      <Link href="/feed" className="font-medium text-accent hover:underline">
        ← Back to feed
      </Link>
    </p>
  );
}

/**
 * Resume Builder. The cover letter used to be a second tab here while the
 * sidebar's Cover Letter Builder opened a "coming soon" page. It now has its
 * own page (/studio/cover-letter), and this links to it for the same job.
 */
export function TailorClient({ job }: { job: JobSummary }) {
  return (
    <div className="space-y-5">
      <JobHeader job={job} />
      <ResumeTailor job={job} />
      <p className="text-[13px] text-muted">
        Need a cover letter too?{' '}
        <Link
          href={`/studio/cover-letter?job_id=${encodeURIComponent(job.jobId)}`}
          className="font-semibold text-accent hover:underline"
        >
          Write one for this job →
        </Link>
      </p>
      <BackToFeed />
    </div>
  );
}

/** Cover Letter Builder, for one job, opening on the letters already saved for it. */
export function CoverLetterClient({ job, saved }: { job: JobSummary; saved: SavedLetter[] }) {
  return (
    <div className="space-y-5">
      <JobHeader job={job} />
      <CoverLetterBuilder job={job} saved={saved} />
      <p className="text-[13px] text-muted">
        Want a résumé tailored to it as well?{' '}
        <Link
          href={`/studio/resume?job_id=${encodeURIComponent(job.jobId)}`}
          className="font-semibold text-accent hover:underline"
        >
          Open Resume Builder →
        </Link>
      </p>
      <BackToFeed />
    </div>
  );
}
