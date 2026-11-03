import { describe, expect, it } from 'vitest';
import { stripToPath } from '../WebAnalytics';

describe('stripToPath', () => {
  it('drops the query string, so job ids never leave the app', () => {
    expect(
      stripToPath({ type: 'pageview', url: 'https://weavio.app/studio/coach?job_id=abc&application_id=def' }),
    ).toEqual({ type: 'pageview', url: 'https://weavio.app/studio/coach' });
  });

  it('drops the sign-in code on the auth callback', () => {
    expect(stripToPath({ type: 'pageview', url: 'https://weavio.app/auth/callback?code=secret&next=/feed' }).url).toBe(
      'https://weavio.app/auth/callback',
    );
  });

  it('drops tokens after the #', () => {
    expect(stripToPath({ type: 'pageview', url: 'https://weavio.app/reset#access_token=secret' }).url).toBe(
      'https://weavio.app/reset',
    );
  });

  it('leaves a plain path alone', () => {
    expect(stripToPath({ type: 'pageview', url: 'https://weavio.app/' }).url).toBe('https://weavio.app/');
  });
});
