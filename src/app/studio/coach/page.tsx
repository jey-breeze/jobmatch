import { StudioPlaceholder } from '../StudioPlaceholder';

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
