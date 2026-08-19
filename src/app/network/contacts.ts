/** Fields a contact form submits, before validation/normalization. */
export interface ContactFormValues {
  name?: string;
  company?: string;
  role?: string;
  email?: string;
  linkedin?: string;
  notes?: string;
}

/** Normalized, insertable contact fields. */
export interface ContactValues {
  name: string;
  company: string | null;
  role: string | null;
  email: string | null;
  linkedin: string | null;
  notes: string | null;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Validates and normalizes a contact form's raw values. `name` is required;
 * `email` (if given) must look like an email; every other field trims to a
 * value or null. Pure — used by both the client form and the server action, so
 * the server never trusts the client's copy.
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
      notes: clean(raw.notes),
    },
    error: null,
  };
}
