import { redirect } from 'next/navigation';
import { Alert, Card } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { EMPTY_RESUME_SIGNAL, type ResumeSignal } from '@/lib/types';
import { ReuploadForm } from './ReuploadForm';

const STATUS_TONE: Record<string, string> = {
  parsed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  failed: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
};

export default async function ResumeSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  const { data: resume, error } = await supabase
    .from('resumes')
    .select('*')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return <Alert tone="error">Failed to load your resume: {error.message}</Alert>;
  }

  const signal: ResumeSignal | null =
    resume?.parse_status === 'parsed' && resume.parsed && typeof resume.parsed === 'object'
      ? { ...EMPTY_RESUME_SIGNAL, ...(resume.parsed as Partial<ResumeSignal>) }
      : null;

  return (
    <div className="space-y-4">
      <Card>
        <h2 className="mb-3 text-sm font-semibold">Current resume</h2>
        {resume ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{resume.file_name ?? 'Unnamed file'}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[resume.parse_status] ?? 'bg-border/60 text-muted'}`}
              >
                {resume.parse_status}
              </span>
            </div>
            {resume.parse_status === 'failed' && resume.parse_error ? (
              <Alert tone="error">{resume.parse_error}</Alert>
            ) : null}
            {signal ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-muted">Years of experience</p>
                  <p>{signal.years_experience ?? 'Unknown'}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted">Inferred seniority</p>
                  <p>{signal.seniority ?? 'Unknown'}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted">Titles</p>
                  <p>{signal.titles.length > 0 ? signal.titles.join(', ') : 'None found'}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted">Industries</p>
                  <p>{signal.industries.length > 0 ? signal.industries.join(', ') : 'None found'}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs font-medium text-muted">Skills</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {signal.skills.length > 0 ? (
                      signal.skills.map((skill) => (
                        <span
                          key={skill}
                          className="rounded-full bg-border/60 px-2 py-0.5 text-xs"
                        >
                          {skill}
                        </span>
                      ))
                    ) : (
                      <span className="text-muted">None found</span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-muted">
                {resume.parse_status === 'pending'
                  ? 'Still parsing — check back shortly.'
                  : 'No parsed signal available for this resume.'}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">No resume on file yet.</p>
        )}
      </Card>

      <Card>
        <ReuploadForm />
      </Card>
    </div>
  );
}
