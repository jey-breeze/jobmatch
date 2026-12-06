import type { ResumeFormat, TailorModeChoice } from '../../src/lib/ext/protocol';
import { withReference, type TailorResult } from './api';

/**
 * Tailoring runs in the background worker, not the popup.
 *
 * A tailor takes about a minute, and a popup closes the moment the user clicks
 * back into the page, which would cancel the request (the server would still
 * finish and spend the LLM call, and the file would be lost). So the popup asks
 * the background worker to run it, the worker records progress and the finished
 * file in `chrome.storage.session` under the job's key, and any popup opened on
 * that job reads it from there and hears it change.
 *
 * No `chrome.*` here: storage and the network are passed in, so the flow is
 * unit-tested. background.ts wires the real ones.
 */

export const MSG_TAILOR_START = 'weave:tailor:start';

export interface TailorStartMessage {
  type: typeof MSG_TAILOR_START;
  jobId: string;
  format: ResumeFormat;
  mode: TailorModeChoice;
}

export type TailorJob =
  | { status: 'running'; format: ResumeFormat; mode: TailorModeChoice; startedAt: number }
  | {
      status: 'done';
      format: ResumeFormat;
      mode: TailorModeChoice;
      filename: string;
      mime: string;
      /** The file, base64: storage holds JSON, not bytes. A resume is ~25 KB. */
      data: string;
      atsScore: number | null;
      finishedAt: number;
    }
  | {
      status: 'failed';
      format: ResumeFormat;
      mode: TailorModeChoice;
      /** Weavio's code (upgrade, no_resume, limit, ...), `auth`, `network`, or `server`. */
      code: string;
      message: string;
    };

export const tailorKey = (jobId: string) => `tailor:${jobId}`;

/** A job still marked running after this long was cut off (worker killed, browser closed). */
export const STALE_RUNNING_MS = 3 * 60 * 1000;

export function isActive(job: TailorJob | null, now: number): boolean {
  return job?.status === 'running' && now - job.startedAt < STALE_RUNNING_MS;
}

export interface TailorPrefs {
  format: ResumeFormat;
  mode: TailorModeChoice;
}

export const DEFAULT_PREFS: TailorPrefs = { format: 'pdf', mode: 'polish' };
export const PREFS_KEY = 'tailorPrefs';

export function readPrefs(value: unknown): TailorPrefs {
  const v = (value ?? {}) as Partial<TailorPrefs>;
  return {
    format: v.format === 'docx' ? 'docx' : 'pdf',
    mode: v.mode === 'rewrite' ? 'rewrite' : 'polish',
  };
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function fromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export interface TailorDeps {
  /** The stored token, or null when the browser isn't connected. */
  token: () => Promise<string | null>;
  tailor: (token: string, request: Omit<TailorStartMessage, 'type'>) => Promise<TailorResult>;
  read: (jobId: string) => Promise<TailorJob | null>;
  write: (jobId: string, job: TailorJob) => Promise<void>;
  now: () => number;
}

const FAILURE_TEXT: Record<'auth' | 'network' | 'server', string> = {
  auth: 'This browser was disconnected from Weavio. Connect again to tailor.',
  network: 'Couldn’t reach Weavio. Check your connection and try again.',
  server: 'Weavio had a problem tailoring your resume. Try again in a moment.',
};

/**
 * Run one tailor for a job and record every step. A second request for a job
 * whose tailor is still running is ignored (returns false), so double clicks
 * and a reopened popup never pay for two.
 */
export async function runTailor(request: Omit<TailorStartMessage, 'type'>, deps: TailorDeps): Promise<boolean> {
  const { jobId, format, mode } = request;
  if (isActive(await deps.read(jobId), deps.now())) return false;

  await deps.write(jobId, { status: 'running', format, mode, startedAt: deps.now() });

  const token = await deps.token();
  if (!token) {
    await deps.write(jobId, { status: 'failed', format, mode, code: 'auth', message: FAILURE_TEXT.auth });
    return true;
  }

  const result = await deps.tailor(token, { jobId, format, mode });
  if (result.kind === 'ok') {
    const { file } = result;
    await deps.write(jobId, {
      status: 'done',
      format,
      mode,
      filename: file.filename,
      mime: file.mime,
      data: toBase64(file.bytes),
      atsScore: file.atsScore,
      finishedAt: deps.now(),
    });
  } else if (result.kind === 'rejected') {
    await deps.write(jobId, { status: 'failed', format, mode, code: result.code ?? 'rejected', message: result.message });
  } else {
    const message =
      result.kind === 'server' ? withReference(result.message ?? FAILURE_TEXT.server, result.ref) : FAILURE_TEXT[result.kind];
    await deps.write(jobId, { status: 'failed', format, mode, code: result.kind, message });
  }
  return true;
}
