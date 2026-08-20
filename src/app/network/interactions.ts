/** Preset interaction types — the UI suggests these but also accepts free text. */
export const INTERACTION_KINDS = ['Call', 'Email', 'Meeting', 'Message', 'Other'] as const;

/** Raw interaction form values, before validation. */
export interface InteractionFormValues {
  kind?: string;
  occurred_on?: string;
  note?: string;
}

/** Normalized, insertable interaction fields (keys match the DB columns). */
export interface InteractionValues {
  kind: string | null;
  occurred_on: string;
  note: string | null;
}

/**
 * Validates and normalizes an interaction entry. A valid date is required (the
 * form defaults it to today); the entry must carry at least a kind or a note,
 * so an empty touchpoint can't be logged. Pure — shared by the client form and
 * the server action.
 */
export function parseInteractionInput(raw: InteractionFormValues): {
  values: InteractionValues | null;
  error: string | null;
} {
  const occurred = (raw.occurred_on ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(occurred)) {
    return { values: null, error: 'A valid date is required.' };
  }

  const kind = (raw.kind ?? '').trim();
  const note = (raw.note ?? '').trim();
  if (!kind && !note) {
    return { values: null, error: 'Add a note or pick a type.' };
  }

  return {
    values: { kind: kind || null, occurred_on: occurred, note: note || null },
    error: null,
  };
}

/** Short date label for a log entry, e.g. "Aug 24, 2026". ISO date in. */
export function formatInteractionDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  // Date-only ISO parses as UTC midnight; format in UTC to avoid a day shift.
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}
