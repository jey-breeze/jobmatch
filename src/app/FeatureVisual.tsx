/**
 * The picture beside a landing-page feature. For now a clay numeral, a
 * placeholder until the illustrations are cleared for use; when they are, swap
 * this component's body and the page layout stays as it is.
 *
 * Slot size: 56px tall on phones (left-aligned, above the title), a 160x120
 * box on desktop (centered, left of the text). The design handoff's spec for
 * the illustrations: transparent line art at 2x or larger, framed squares sized
 * by height (104 mobile / 136 desktop), the wide thumbs-up by width (128 / 160),
 * recolored in dark mode with a CSS mask rather than `invert`.
 *
 * Decorative: the feature's heading carries the meaning.
 */
export function FeatureVisual({ index }: { index: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex h-14 items-center font-wordmark text-[56px] leading-none text-accent md:h-[120px] md:justify-center md:text-[112px]"
    >
      {index + 1}
    </div>
  );
}
