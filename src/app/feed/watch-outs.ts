/**
 * Watch-out chip labels.
 *
 * These are the deal-breaker flags extracted at ingestion, written as the
 * thing the reader would want to know before applying rather than as the flag
 * name. Below alarm level on purpose: amber, not red — a hybrid requirement is
 * worth knowing, not a failure.
 */
export const WATCH_OUT_LABEL: Record<string, string> = {
  travel: 'Travel required',
  on_call: 'On-call rotation',
  onsite_required: 'Onsite required',
  no_sponsorship: 'No visa sponsorship',
  contract_only: 'Contract only',
  security_clearance: 'Security clearance required',
  unpaid_equity_only: 'Equity-only pay',
};
