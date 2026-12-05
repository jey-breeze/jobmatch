import type { DenyReason } from '@/lib/types';

/**
 * What the deny reasons say on screen. The keys and what each one teaches the
 * learning layer live in src/lib/types.ts (DENY_REASONS) and
 * src/lib/matching/learning.ts (DENY_REASON_SCOPE).
 */
export const DENY_REASON_LABELS: { key: DenyReason; label: string }[] = [
  { key: 'wrong_field', label: 'Not the work I want' },
  { key: 'not_my_industry', label: 'Not my industry' },
  { key: 'wrong_company', label: 'Not this company' },
  { key: 'too_senior', label: 'Too senior' },
  { key: 'too_junior', label: 'Too junior' },
  { key: 'comp_too_low', label: 'Pay too low' },
  { key: 'wrong_location', label: 'Wrong location' },
];
