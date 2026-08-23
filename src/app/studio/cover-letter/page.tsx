import { StudioPlaceholder } from '../StudioPlaceholder';

export default function CoverLetterBuilderPage() {
  return (
    <StudioPlaceholder
      tool="cover_letter_builder"
      title="Cover Letter Builder"
      lede="A letter written for one posting — addressing what it asks for, in its own terms."
      points={[
        'Drafts from the role’s actual requirements and your record against them.',
        'Leads with your strengths for this job, and addresses the gaps instead of hoping nobody notices.',
        'Saved per role, so the letter is there when the interview request lands.',
      ]}
    />
  );
}
