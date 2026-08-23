import { StudioPlaceholder } from '../StudioPlaceholder';

export default function ResumeBuilderPage() {
  return (
    <StudioPlaceholder
      tool="resume_builder"
      title="Resume Builder"
      lede="Tailor your résumé to a specific role — starting from what you already have, aimed at what the posting actually asks."
      points={[
        'Starts from your uploaded résumé and your corrections, never from a blank page.',
        'Reads the posting’s requirements and shows you which ones your draft answers.',
        'Your candidate profile stays yours — a tailored résumé never changes how jobs are scored for you.',
      ]}
    />
  );
}
