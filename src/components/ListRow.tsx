import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import { Icon, type IconName } from './icons';

interface ListRowBase {
  /** Main line (16px, one line with ellipsis). */
  title: ReactNode;
  /** Second line (13px faint, one line with ellipsis). */
  subtitle?: ReactNode;
  /** Shorthand for a 32px rounded icon tile in the leading slot. */
  icon?: IconName;
  /** Anything else for the leading slot: a swatch dot, a Ring, an avatar, a checkbox. */
  leading?: ReactNode;
  /** Right-hand value: an amount, a badge, a switch. */
  trailing?: ReactNode;
  /** Show a chevron after the trailing value. Defaults to true for links and buttons. */
  chevron?: boolean;
  /** Coral title, for destructive rows ("Delete all data"). */
  tone?: 'danger';
  /** Accessible name override for the whole row (defaults to its text). */
  ariaLabel?: string;
  className?: string;
}

/** Renders as a router Link. Pass `state={{ fromLabel: 'More' }}` for an origin-aware back link. */
interface LinkRow extends ListRowBase {
  to: To;
  state?: unknown;
  replace?: boolean;
  onClick?: never;
}
/** Renders as a button (opens a sheet, toggles something). */
interface ButtonRow extends ListRowBase {
  onClick: () => void;
  to?: never;
  /** e.g. 'dialog' when the row opens a sheet. */
  hasPopup?: 'dialog' | 'menu';
  disabled?: boolean;
}
/** Static row: no tap target. */
interface StaticRow extends ListRowBase {
  to?: never;
  onClick?: never;
}

export type ListRowProps = LinkRow | ButtonRow | StaticRow;

/**
 * One row of an inset grouped list (min 56px): leading icon/dot/ring, title and subtitle,
 * trailing value and chevron. The whole row is the tap target. Must sit inside a `ListGroup`
 * (it renders an `<li>`).
 */
export function ListRow(props: ListRowProps) {
  const { title, subtitle, icon, leading, trailing, tone, ariaLabel, className = '' } = props;
  const interactive = props.to !== undefined || props.onClick !== undefined;
  const chevron = props.chevron ?? interactive;
  const content = (
    <>
      {(icon || leading) && (
        <span className="list-row-lead">
          {icon ? (
            <span className="list-row-icon">
              <Icon name={icon} size={18} />
            </span>
          ) : (
            leading
          )}
        </span>
      )}
      <span className="list-row-main">
        <span className="list-row-title">{title}</span>
        {subtitle && <span className="list-row-sub">{subtitle}</span>}
      </span>
      {(trailing !== undefined || chevron) && (
        <span className="list-row-trail">
          {trailing}
          {chevron && (
            <span className="list-row-chevron">
              <Icon name="chevron-right" size={16} />
            </span>
          )}
        </span>
      )}
    </>
  );
  const cls = `list-row ${className}`.trim();
  let inner: ReactNode;
  if (props.to !== undefined) {
    inner = (
      <Link
        to={props.to}
        state={props.state}
        replace={props.replace}
        className={cls}
        data-tone={tone}
        aria-label={ariaLabel}
      >
        {content}
      </Link>
    );
  } else if (props.onClick !== undefined) {
    inner = (
      <button
        type="button"
        className={cls}
        data-tone={tone}
        aria-label={ariaLabel}
        aria-haspopup={props.hasPopup}
        disabled={props.disabled}
        onClick={props.onClick}
      >
        {content}
      </button>
    );
  } else {
    inner = (
      <div className={cls} data-tone={tone} aria-label={ariaLabel}>
        {content}
      </div>
    );
  }
  return <li className="list-group-item">{inner}</li>;
}

/**
 * An inset rounded list ("grouped table") with an optional header and footer. Children are
 * `ListRow`s (or your own `<li>`s). The header is an `<h2>` and names the list for screen readers.
 */
export function ListGroup({
  header,
  footer,
  children,
  label,
  className = '',
  headingLevel = 2,
}: {
  /** Small heading above the list ("Plan", "Money"). */
  header?: ReactNode;
  /** Muted note under the list. */
  footer?: ReactNode;
  children: ReactNode;
  /** Accessible name when there is no visible header. */
  label?: string;
  className?: string;
  headingLevel?: 2 | 3;
}) {
  const H = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <section className={`list-group-section ${className}`.trim()} aria-label={label}>
      {header && <H className="list-group-header">{header}</H>}
      <ul className="list-group">{children}</ul>
      {footer && <div className="list-group-footer">{footer}</div>}
    </section>
  );
}
