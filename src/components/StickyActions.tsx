import type { ReactNode } from 'react';

/**
 * The page's primary action(s) in the thumb zone: fixed just above the tab bar (and the home
 * indicator) on phones, in normal flow on desktop. The page gets matching bottom padding
 * automatically (`.main:has(.sticky-actions)`), so nothing hides behind it.
 * Put the primary button first; at most one primary per bar.
 */
export function StickyActions({
  children,
  note,
  label,
  className = '',
}: {
  children: ReactNode;
  /** One short line above the buttons ("3 selected", "Step 2 of 5"). */
  note?: ReactNode;
  /** Accessible name; makes the bar a named region (e.g. "Bulk actions"). */
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={`sticky-actions ${className}`.trim()}
      role={label ? 'region' : undefined}
      aria-label={label}
    >
      {note && <div className="sticky-actions-note">{note}</div>}
      <div className="sticky-actions-buttons">{children}</div>
    </div>
  );
}
