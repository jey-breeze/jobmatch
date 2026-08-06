'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { Button, Field, Input, Alert } from '@/components/ui';
import { signUpWithPassword } from './actions';
import { initialAuthFormState } from '../login/form-state';

export function SignupForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(signUpWithPassword, initialAuthFormState);

  return (
    <div className="space-y-4">
      <form action={formAction} className="space-y-1">
        <input type="hidden" name="next" value={next} />
        <Field label="Email">
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" help="At least 8 characters.">
          <Input name="password" type="password" autoComplete="new-password" minLength={8} required />
        </Field>
        <Field label="Confirm password">
          <Input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required />
        </Field>
        {state.error ? (
          <div className="mb-4">
            <Alert tone="error">{state.error}</Alert>
          </div>
        ) : null}
        {state.notice ? (
          <div className="mb-4">
            <Alert tone="success">{state.notice}</Alert>
          </div>
        ) : null}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>

      <p className="text-center text-sm text-muted">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
