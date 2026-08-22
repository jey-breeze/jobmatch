import { cx } from '@/components/ui';
import { companyInitials, companyTint } from './company-mark';

/**
 * A company's mark: its initials on a tint derived from its name.
 *
 * Stands in for a logo, and will remain the fallback once real logos exist —
 * some companies will never resolve one, so this is not throwaway scaffolding.
 * It costs nothing: no data, no network, no storage, and it works for every
 * company in the index today.
 *
 * The tint is hashed from the name rather than fixed, unlike the single clay
 * circle on the network page. With a handful of contacts one colour is fine;
 * across thousands of employers an identical mark on every row is wallpaper,
 * and the point of a mark is to be recognised before it is read.
 *
 * A rounded square, not a circle: circles read as people, squares as
 * organisations, which is also how every ATS and job board draws them.
 */
export function CompanyMark({
  name,
  size = 20,
  className,
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const tint = companyTint(name);
  return (
    <span
      // Decorative: the company name is always rendered next to it, so a
      // screen reader announcing the initials too would just stutter.
      aria-hidden="true"
      className={cx(
        'inline-flex shrink-0 items-center justify-center font-bold leading-none',
        `cm-tint-${tint}`,
        className,
      )}
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(4, Math.round(size * 0.3)),
        fontSize: Math.max(9, Math.round(size * 0.46)),
        background: 'var(--cm-bg)',
        color: 'var(--cm-fg)',
      }}
    >
      {companyInitials(name)}
    </span>
  );
}

/** Re-exported so callers need only one import. */
export { MARK_TINTS, companyInitials, companyTint } from './company-mark';
