import { describe, expect, it } from 'vitest';
import { PRIVACY_NOTICE, noticeToShow } from '../legal';
import type { PrivacyNotice } from '../types';

const notice: PrivacyNotice = {
  id: '2026-12-example',
  effective: 'December 1, 2026',
  summary: 'Weavio will start doing something new.',
};

describe('noticeToShow', () => {
  it('shows a notice the user has not dismissed', () => {
    expect(noticeToShow(notice, null)).toBe(notice);
  });

  it('hides a notice the user dismissed', () => {
    expect(noticeToShow(notice, '2026-12-example')).toBeNull();
  });

  it('shows a new notice even after an older one was dismissed', () => {
    expect(noticeToShow(notice, '2026-06-older')).toBe(notice);
  });

  it('shows nothing when there is no notice', () => {
    expect(noticeToShow(null, null)).toBeNull();
    expect(noticeToShow(null, '2026-12-example')).toBeNull();
  });
});

describe('PRIVACY_NOTICE', () => {
  it('has the fields the banner needs when one is set', () => {
    if (PRIVACY_NOTICE === null) return;
    expect(PRIVACY_NOTICE.id.trim()).not.toBe('');
    expect(PRIVACY_NOTICE.effective.trim()).not.toBe('');
    expect(PRIVACY_NOTICE.summary.trim()).not.toBe('');
  });
});
