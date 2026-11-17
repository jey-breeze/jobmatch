/**
 * Maps Supabase auth errors to copy we choose, so a raw provider string never
 * reaches the user. Every message offers a way out rather than just naming the
 * failure — the register the whole auth flow is written in.
 *
 * Returns a `code` too: the invalid-credentials banner needs embedded links
 * (Reset password, and a pointer to the sign-in link below the form), so the
 * login card renders that one from the code rather than from a flat string.
 */
export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'already_registered'
  | 'rate_limited'
  | 'invalid_email'
  | 'weak_password'
  | 'generic';

export interface AuthError {
  code: AuthErrorCode;
  message: string;
}

/** Best-effort classification from Supabase's message/status. */
export function mapAuthError(raw: { message?: string; status?: number; code?: string } | null): AuthError {
  const text = (raw?.message ?? '').toLowerCase();

  if (text.includes('invalid login credentials')) {
    return {
      code: 'invalid_credentials',
      message: "We don't recognize that email and password together.",
    };
  }
  if (text.includes('email not confirmed')) {
    return {
      code: 'email_not_confirmed',
      message: 'Confirm your email first — the link is in your inbox. We can resend it below.',
    };
  }
  if (text.includes('already registered') || text.includes('already been registered')) {
    return {
      code: 'already_registered',
      message: 'That email already has an account. Log in instead, or reset your password.',
    };
  }
  if (raw?.status === 429 || text.includes('rate limit') || text.includes('for security purposes')) {
    return {
      code: 'rate_limited',
      message: 'Too many attempts just now. Give it a minute, then try again.',
    };
  }
  if (text.includes('unable to validate email') || text.includes('invalid email')) {
    return { code: 'invalid_email', message: "That email doesn't look right — check it and retry." };
  }
  // Supabase also rejects addresses it can't deliver to, such as made-up
  // domains: 'Email address "a@test.com" is invalid' (email_address_invalid).
  // Before this, that fell through to "Something went wrong on our end".
  if (raw?.code === 'email_address_invalid' || /email address .* is invalid/.test(text)) {
    return {
      code: 'invalid_email',
      message: "We can't send mail to that address. Check it, or use one you can open.",
    };
  }
  if (text.includes('password') && (text.includes('at least') || text.includes('should be'))) {
    return { code: 'weak_password', message: 'Use at least 8 characters.' };
  }
  return {
    code: 'generic',
    message: 'Something went wrong on our end. Try again in a moment.',
  };
}
