/**
 * Shared auth form state.
 *
 * This deliberately lives outside `actions.ts`: a `'use server'` module may only
 * export async functions, so exporting a plain object from there fails at
 * runtime with "A 'use server' file can only export async functions, found
 * object." Types are erased and would be fine, but the initial-state constant
 * is a real value.
 */

export interface AuthFormState {
  error: string | null;
  notice?: string | null;
}

export const initialAuthFormState: AuthFormState = { error: null, notice: null };
