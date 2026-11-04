import { useId } from 'react';

/**
 * The Weavio mark: four crossed strands. Two are solid (red, coral) and two
 * run the brand gradient (red to orange) at 83% opacity on top, which is what
 * tints the crossings. Redrawn from the brand files, so its colors are fixed
 * and read on light and dark grounds alike.
 *
 * Every instance gets its own gradient ids: the sidebar renders the mark twice
 * (desktop column and phone drawer), and Chrome won't paint a gradient whose
 * definition sits inside a hidden copy.
 *
 * Keep in step with src/app/icon.svg and extension/static/icons/icon.svg.
 */
export const MARK_VIEWBOX = '214 214 770 770';
export const STRAND =
  'M-382 0L-377-14L-363-27L-340-39L-309-47L-270-54L-225-57L-173-59L173-59L225-57L270-54L309-47L340-39L363-27L377-14L382 0L377 14L363 27L340 39L309 47L270 54L225 57L173 59L-173 59L-225 57L-270 54L-309 47L-340 39L-363 27L-377 14Z';

export function WeaveMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const grad = `wm-${id}`;
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} className={className} role="img" aria-label="Weavio">
      <defs>
        <linearGradient id={grad} gradientUnits="userSpaceOnUse" x1="-382" y1="0" x2="382" y2="0">
          <stop offset="0" stopColor="#ff3131" />
          <stop offset="1" stopColor="#ff914d" />
        </linearGradient>
      </defs>
      <path d={STRAND} transform="translate(502.9 513.2) rotate(133.54)" fill="#ff3131" />
      <path d={STRAND} transform="translate(659.3 685.4) rotate(133.53)" fill="#ff5757" />
      <path d={STRAND} transform="translate(693.4 510.6) rotate(45.69)" fill={`url(#${grad})`} fillOpacity={0.83} />
      <path d={STRAND} transform="translate(505.6 655.2) rotate(45.74)" fill={`url(#${grad})`} fillOpacity={0.83} />
    </svg>
  );
}
