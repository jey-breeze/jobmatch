/**
 * The Weavio logo — a 2×2 woven diamond (clay + tan strands, over-under). Pure
 * SVG; strand colors come from the --mark-a / --mark-b tokens, so it adapts to
 * light and dark automatically.
 */
export function WeaveMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={className}
      role="img"
      aria-label="Weavio"
    >
      <g transform="rotate(45 60 60)">
        <rect x="33" y="8" width="18" height="104" rx="9" fill="var(--mark-a)" />
        <rect x="69" y="8" width="18" height="104" rx="9" fill="var(--mark-a)" />
        <rect x="8" y="33" width="104" height="18" rx="9" fill="var(--mark-b)" />
        <rect x="8" y="69" width="104" height="18" rx="9" fill="var(--mark-b)" />
        <rect x="69" y="33" width="18" height="18" rx="5" fill="var(--mark-a)" />
        <rect x="33" y="69" width="18" height="18" rx="5" fill="var(--mark-a)" />
      </g>
    </svg>
  );
}
