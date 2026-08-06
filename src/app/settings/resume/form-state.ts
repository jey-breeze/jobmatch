/** See src/app/login/form-state.ts — `'use server'` files may only export async functions. */
export interface ResumeUploadState {
  error: string | null;
  notice: string | null;
}

export const initialResumeUploadState: ResumeUploadState = { error: null, notice: null };
