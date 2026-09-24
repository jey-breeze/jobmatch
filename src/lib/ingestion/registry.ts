import type { JobSourceAdapter, JobSourceType } from '@/lib/types';
import { JOB_SOURCE_TYPES } from '@/lib/types';
import { adzunaAdapter } from './adapters/adzuna';
import { ashbyAdapter } from './adapters/ashby';
import { greenhouseAdapter } from './adapters/greenhouse';
import { leverAdapter } from './adapters/lever';
import { linkedinEmailAdapter } from './adapters/linkedin-email';
import { remoteokAdapter } from './adapters/remoteok';
import { remotiveAdapter } from './adapters/remotive';
import { usajobsAdapter } from './adapters/usajobs';
import { workdayAdapter } from './adapters/workday';

/**
 * The single extension point for job sources. Everything downstream (the
 * runner, the Settings "add a source" UI) is driven off this map — no
 * adapter-specific branching should exist anywhere else in the codebase.
 */
export const ADAPTERS: Record<JobSourceType, JobSourceAdapter> = {
  remotive: remotiveAdapter,
  remoteok: remoteokAdapter,
  greenhouse: greenhouseAdapter,
  lever: leverAdapter,
  ashby: ashbyAdapter,
  adzuna: adzunaAdapter,
  usajobs: usajobsAdapter,
  linkedin_email: linkedinEmailAdapter,
  workday: workdayAdapter,
};

export function getAdapter(type: JobSourceType): JobSourceAdapter {
  const adapter = ADAPTERS[type];
  if (!adapter) {
    throw new Error(
      `No job source adapter registered for type "${type}". Known types: ${JOB_SOURCE_TYPES.join(', ')}`,
    );
  }
  return adapter;
}
