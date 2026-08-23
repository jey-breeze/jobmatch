import { StudioPlaceholder } from '../StudioPlaceholder';

export default function CoverLetterBuilderPage() {
  return (
    <StudioPlaceholder
      tool="cover_letter_builder"
      title="Cover Letter Builder"
      lede="Write a cover letter for the job in front of you, not a template."
      points={[
        'Works from the posting and your background.',
        'Leads with your strengths and doesn\'t dodge the gaps.',
        'Saved with the job, so it\'s there when you need it.',
      ]}
    />
  );
}
