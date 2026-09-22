import { StudioPlaceholder } from '../StudioPlaceholder';

// The end-of-session scoring pass runs on Sonnet and can take longer than the
// platform default; raise the ceiling for every Server Action on this route.
export const maxDuration = 60;

export default function InterviewCoachPage() {
  return (
    <StudioPlaceholder
      tool="interview_coach"
      title="Interview Coach"
      lede="Practice for the interview you actually have."
      points={[
        'Questions built from the role and your resume.',
        'Real follow-ups, like a real interviewer.',
        'Ready when an application moves to Interview.',
      ]}
    />
  );
}
