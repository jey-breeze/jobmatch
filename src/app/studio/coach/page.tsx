import { StudioPlaceholder } from '../StudioPlaceholder';

export default function InterviewCoachPage() {
  return (
    <StudioPlaceholder
      tool="interview_coach"
      title="Interview Coach"
      lede="Practice for a specific interview — the role, the company, and the questions your background invites."
      points={[
        'Preps you against the posting you’re interviewing for, not generic question lists.',
        'Knows your résumé, so it pushes on the answers an interviewer would push on.',
        'Works from your tracker — when a card moves to Interview, the prep is one click away.',
      ]}
    />
  );
}
