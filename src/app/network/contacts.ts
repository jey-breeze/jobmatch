/** Preset picklist options — the UI suggests these but also accepts free text. */
export const STATUS_OPTIONS = [
  'To be contacted',
  'Follow up needed',
  'Meeting scheduled',
  'Thank you sent',
] as const;

export const GOAL_OPTIONS = [
  'Networking',
  'Informational Interview',
  'Request Referral',
  'Research Interviewer',
  'Research Career',
] as const;

/** Fields a contact form submits, before validation/normalization. */
export interface ContactFormValues {
  name?: string;
  company?: string;
  role?: string;
  email?: string;
  linkedin?: string;
  status?: string;
  goal?: string;
  follow_up_date?: string;
  notes?: string;
}

/** Normalized, insertable contact fields (keys match the DB columns). */
export interface ContactValues {
  name: string;
  company: string | null;
  role: string | null;
  email: string | null;
  linkedin: string | null;
  status: string | null;
  goal: string | null;
  follow_up_date: string | null;
  notes: string | null;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Validates and normalizes a contact form's raw values. `name` is required;
 * `email` (if given) must look like an email; `follow_up_date` (if given) must
 * be YYYY-MM-DD; every other field trims to a value or null. Status and goal
 * are free text (preset picklists are only UI suggestions). Pure — used by both
 * the client form and the server action, so the server never trusts the client.
 */
export function parseContactInput(raw: ContactFormValues): {
  values: ContactValues | null;
  error: string | null;
} {
  const name = (raw.name ?? '').trim();
  if (!name) return { values: null, error: 'Name is required.' };

  const email = (raw.email ?? '').trim();
  if (email && !EMAIL_RE.test(email)) {
    return { values: null, error: "That email doesn't look right." };
  }

  const followUp = (raw.follow_up_date ?? '').trim();
  const clean = (s?: string): string | null => {
    const t = (s ?? '').trim();
    return t.length > 0 ? t : null;
  };

  return {
    values: {
      name,
      company: clean(raw.company),
      role: clean(raw.role),
      email: email.length > 0 ? email : null,
      linkedin: clean(raw.linkedin),
      status: clean(raw.status),
      goal: clean(raw.goal),
      follow_up_date: /^\d{4}-\d{2}-\d{2}$/.test(followUp) ? followUp : null,
      notes: clean(raw.notes),
    },
    error: null,
  };
}

/** Compact follow-up label: "overdue" / "due today" / "Mon D". ISO dates. */
export function formatFollowUp(iso: string, today: string): string {
  if (iso < today) return 'overdue';
  if (iso === today) return 'due today';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  // Date-only ISO parses as UTC midnight; format in UTC or a behind-UTC zone
  // renders the previous day.
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    date,
  );
}

/**
 * The local contact list with any contact the server now has that it lacks,
 * newest first. Rows already present keep their local (possibly optimistic)
 * state. Returns `current` itself when nothing is new, so React can skip the
 * update.
 */
export function withNewContacts<T extends { contact: { id: string } }>(current: T[], incoming: T[]): T[] {
  const known = new Set(current.map((e) => e.contact.id));
  const added = incoming.filter((e) => !known.has(e.contact.id));
  return added.length > 0 ? [...added, ...current] : current;
}
