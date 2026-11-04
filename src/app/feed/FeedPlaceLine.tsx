import Link from 'next/link';
import { feedHref, type FeedQuery } from './query';

/**
 * One line under the count saying the inbox is limited to the user's places,
 * how many jobs elsewhere that hides, and the switch to see them. Renders
 * nothing when they chose no places, or when nothing is hidden and they
 * haven't switched to every location.
 */
export function FeedPlaceLine({
  query,
  places,
  remote,
  hidden,
}: {
  query: FeedQuery;
  /** Their chosen locations, as written. */
  places: readonly string[];
  /** They accept remote work, so remote jobs count as theirs. */
  remote: boolean;
  /** Inbox jobs hidden for being somewhere else. */
  hidden: number;
}) {
  if (places.length === 0) return null;
  const showingAll = query.where === 'all';
  if (!showingAll && hidden === 0) return null;

  const named = places.length > 3 ? `${places.slice(0, 3).join(', ')} and ${places.length - 3} more` : places.join(', ');
  const link = 'font-semibold text-accent-dark hover:underline';

  return (
    <p className="m-0 mb-2 text-[12.5px] leading-[1.5] text-muted">
      {showingAll ? (
        <>
          Showing every location.{' '}
          <Link href={feedHref(query, { where: 'mine' })} className={link}>
            Only show {named}
            {remote ? ' and remote' : ''}
          </Link>
        </>
      ) : (
        <>
          Showing jobs in {named}
          {remote ? ' and remote' : ''}. {hidden.toLocaleString()} {hidden === 1 ? 'job' : 'jobs'} elsewhere{' '}
          {hidden === 1 ? 'is' : 'are'} hidden.{' '}
          <Link href={feedHref(query, { where: 'all' })} className={link}>
            Show all locations
          </Link>
          {' · '}
          <Link href="/settings/profile" className={link}>
            Change locations
          </Link>
        </>
      )}
    </p>
  );
}
