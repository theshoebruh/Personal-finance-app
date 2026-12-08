import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { BACK_LINKS, TAB_ROOTS } from '@/app/nav';
import { Icon } from './icons';

type BackProp =
  | { to: string; label: string; onLinkClick?: (e: MouseEvent<HTMLAnchorElement>) => void }
  | { onClick: () => void; label: string }
  | null;

/** Router state an in-app link passes so the next page's back link can return to it. */
export interface FromState {
  /** Label for the back link, e.g. "Activity". */
  fromLabel?: string;
}

/**
 * The back link for the current page. Origin-aware: when an in-app link passed
 * `state={{ fromLabel }}`, Back goes to wherever you came from (history -1). Otherwise it falls
 * back to `BACK_LINKS` (deep links, reloads). Tab roots get none.
 */
function useAutoBack(): BackProp {
  const location = useLocation();
  const navigate = useNavigate();
  if (TAB_ROOTS.includes(location.pathname)) return null;
  const fromLabel = (location.state as FromState | null)?.fromLabel;
  if (fromLabel && location.key !== 'default') {
    return { label: fromLabel, onClick: () => navigate(-1) };
  }
  return BACK_LINKS[location.pathname] ?? null;
}

/**
 * The top of every page: a sticky bar (back link, compact title once the large title scrolls
 * away, `trailing` actions) above the large title, an optional subtitle, `actions` on the
 * title row, and an `accessory` row under the title (chips, a search field).
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  trailing,
  accessory,
  back,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Buttons on the large-title row (ghost "+ Add" or an icon button; not filled brass). */
  actions?: ReactNode;
  /** Compact controls in the sticky bar's right side (Select, Filters). Always visible. */
  trailing?: ReactNode;
  /** A row under the title: account/period chips, filter chips. */
  accessory?: ReactNode;
  /** Overrides the automatic back link; `null` hides it. */
  back?: BackProp;
}) {
  const autoBack = useAutoBack();
  const backLink = back === undefined ? autoBack : back;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setCompact(!e?.isIntersecting), {
      rootMargin: '-56px 0px 0px 0px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <header className="page-header">
      <div className="page-bar" data-compact={compact}>
        <div className="page-bar-side">
          {backLink &&
            ('to' in backLink ? (
              <Link className="back-link" to={backLink.to} onClick={backLink.onLinkClick}>
                <Icon name="chevron-left" size={20} />
                {backLink.label}
              </Link>
            ) : (
              <button type="button" className="back-link" onClick={backLink.onClick}>
                <Icon name="chevron-left" size={20} />
                {backLink.label}
              </button>
            ))}
        </div>
        <span className="page-bar-title" aria-hidden="true">
          {title}
        </span>
        <div className="page-bar-side page-bar-trailing">{trailing}</div>
      </div>
      <div className="page-title-row">
        <div className="page-title-text">
          <h1 ref={titleRef}>{title}</h1>
          {subtitle && <p className="page-subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      {accessory && <div className="page-accessory">{accessory}</div>}
    </header>
  );
}
