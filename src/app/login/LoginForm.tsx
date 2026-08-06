'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { Button, Field, Input, Alert } from '@/components/ui';
import { signInWithPassword, sendMagicLink } from './actions';
import { initialAuthFormState } from './form-state';

export function LoginForm({ next, initialError }: { next: string; initialError: string | null }) {
  const [passwordState, passwordAction, passwordPending] = useActionState(
    signInWithPassword,
    initialError ? { error: initialError } : initialAuthFormState,
  );
  const [magicState, magicAction, magicPending] = useActionState(sendMagicLink, initialAuthFormState);

  return (
    <div className="space-y-6">
      <form action={passwordAction} className="space-y-1">
        <input type="hidden" name="next" value={next} />
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password">
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        {passwordState.error ? (
          <div className="mb-4">
            <Alert tone="error">{passwordState.error}</Alert>
          </div>
        ) : null}
        <Button type="submit" className="w-full" disabled={passwordPending}>
          {passwordPending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <div className="flex items-center gap-3 text-xs text-muted">
        <div className="h-px flex-1 bg-border" />
        or
        <div className="h-px flex-1 bg-border" />
      </div>

      <form action={magicAction} className="space-y-1">
        <input type="hidden" name="next" value={next} />
        <Field label="Email me a link" help="No password needed — we'll email you a one-time sign-in link.">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        {magicState.error ? (
          <div className="mb-4">
            <Alert tone="error">{magicState.error}</Alert>
          </div>
        ) : null}
        {magicState.notice ? (
          <div className="mb-4">
            <Alert tone="success">{magicState.notice}</Alert>
          </div>
        ) : null}
        <Button type="submit" variant="secondary" className="w-full" disabled={magicPending}>
          {magicPending ? 'Sending…' : 'Email me a link'}
        </Button>
      </form>

      <p className="text-center text-sm text-muted">
        No account?{' '}
        <Link href="/signup" className="font-medium text-accent hover:underline">
          Sign up
        </Link>
      </p>
    </div>
  );
}
