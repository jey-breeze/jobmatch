/** See src/app/login/form-state.ts — `'use server'` files may only export async functions. */
export interface SourceFormState {
  error: string | null;
  notice: string | null;
}

export const initialSourceFormState: SourceFormState = { error: null, notice: null };
