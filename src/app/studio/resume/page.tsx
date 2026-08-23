import { StudioPlaceholder } from '../StudioPlaceholder';

export default function ResumeBuilderPage() {
  return (
    <StudioPlaceholder
      tool="resume_builder"
      title="Resume Builder"
      lede="Tailor your resume to the job you're applying for."
      points={[
        'Starts from the resume you already uploaded.',
        'Shows what the posting asks for and what your draft covers.',
        'Tailoring a resume never changes your match scores.',
      ]}
    />
  );
}
