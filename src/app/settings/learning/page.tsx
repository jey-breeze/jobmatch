import { redirect } from 'next/navigation';
import { Card } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { loadScoringState } from '@/lib/matching/score';
import { DEFAULT_WEIGHTS, MAX_WEIGHT } from '@/lib/matching/heuristic';
import { FEATURE_NAMES, type FeatureName } from '@/lib/types';
import { ResetLearningButton } from './ResetLearningButton';

const FEATURE_LABELS: Record<FeatureName, string> = {
  title_match: 'Title',
  seniority_match: 'Seniority',
  experience_match: 'Experience',
  education_match: 'Education',
  industry_match: 'Industry',
  location_match: 'Location',
  remote_match: 'Remote fit',
  salary_match: 'Salary',
  company_size_match: 'Company size',
  skills_match: 'Skills',
  recency: 'Freshness',
};

export default async function LearningSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  const state = await loadScoringState(supabase, user.id);

  const affinities = Object.entries(state.token_affinities).filter(([, v]) => v !== 0);
  const positive = affinities.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const negative = affinities.filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]).slice(0, 8);

  return (
    <div className="space-y-6">
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Learning status</h2>
          <span className="text-sm text-muted">
            {state.decision_count} decision{state.decision_count === 1 ? '' : 's'} recorded
          </span>
        </div>
        <p className="text-sm text-muted">
          Every Approve, Deny, Save, and Apply nudges the weights below. Applying moves the model
          hardest, then approving, then saving; denying pulls the opposite direction.
        </p>
      </Card>

      <Card>
        <h2 className="mb-4 text-sm font-semibold">Feature weights</h2>
        <div className="space-y-3">
          {FEATURE_NAMES.map((name) => {
            const current = state.weights[name];
            const base = DEFAULT_WEIGHTS[name];
            return (
              <div key={name}>
                <div className="mb-0.5 flex items-center justify-between text-xs text-muted">
                  <span>{FEATURE_LABELS[name]}</span>
                  <span className="tabular-nums">
                    {current.toFixed(2)}{' '}
                    <span className="text-muted/70">(default {base.toFixed(2)})</span>
                  </span>
                </div>
                <div className="relative h-2 w-full overflow-hidden rounded-full bg-border/60">
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-border"
                    style={{ width: `${Math.min(100, (base / MAX_WEIGHT) * 100)}%` }}
                  />
                  <div
                    className="absolute inset-y-0 left-0 rounded-full bg-accent"
                    style={{ width: `${Math.min(100, (current / MAX_WEIGHT) * 100)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-sm font-semibold">Strongest positive signals</h2>
          {positive.length === 0 ? (
            <p className="text-sm text-muted">Nothing learned yet.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {positive.map(([token, value]) => (
                <li key={token} className="flex items-center justify-between gap-2">
                  <span className="truncate text-muted">{token}</span>
                  <span className="tabular-nums font-semibold text-success">
                    +{value.toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-sm font-semibold">Strongest negative signals</h2>
          {negative.length === 0 ? (
            <p className="text-sm text-muted">Nothing learned yet.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {negative.map(([token, value]) => (
                <li key={token} className="flex items-center justify-between gap-2">
                  <span className="truncate text-muted">{token}</span>
                  <span className="tabular-nums font-semibold text-danger">
                    {value.toFixed(2)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <h2 className="mb-2 text-sm font-semibold">Reset</h2>
        <p className="mb-3 text-sm text-muted">
          Wipe learned weights and token affinities back to defaults. Your decision history stays
          intact — the model will simply start relearning from it.
        </p>
        <ResetLearningButton />
      </Card>
    </div>
  );
}
