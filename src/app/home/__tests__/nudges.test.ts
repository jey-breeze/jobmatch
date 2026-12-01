import { describe, expect, it } from 'vitest';
import { pickNudge } from '../nudges';

const none = { extensionOffered: false, extensionDismissed: false, dreamDue: false, dreamDismissed: false };

describe('pickNudge', () => {
  it('shows the extension first when both are due', () => {
    expect(pickNudge({ ...none, extensionOffered: true, dreamDue: true })).toBe('extension');
  });

  it('falls back to dream companies once the extension is dismissed or not offered', () => {
    expect(pickNudge({ ...none, extensionOffered: true, extensionDismissed: true, dreamDue: true })).toBe('dream');
    expect(pickNudge({ ...none, dreamDue: true })).toBe('dream');
  });

  it('shows nothing when neither is due or both are dismissed', () => {
    expect(pickNudge(none)).toBeNull();
    expect(
      pickNudge({ extensionOffered: true, extensionDismissed: true, dreamDue: true, dreamDismissed: true }),
    ).toBeNull();
  });
});
