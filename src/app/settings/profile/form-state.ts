/** See src/app/login/form-state.ts — `'use server'` files may only export async functions. */
export interface ProfileFormState {
  error: string | null;
  notice: string | null;
}

export const initialProfileFormState: ProfileFormState = { error: null, notice: null };
