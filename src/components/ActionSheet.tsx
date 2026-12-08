import type { ReactNode } from 'react';
import { useConfirm, type ConfirmOptions } from './ConfirmDialog';
import { Icon, type IconName } from './icons';
import { Sheet } from './Sheet';

export interface SheetAction {
  /** Visible text, e.g. "Archive". */
  label: string;
  /** Accessible name when the label alone is ambiguous, e.g. "Archive Woolworths". */
  ariaLabel?: string;
  icon?: IconName;
  /** One line under the label. */
  hint?: ReactNode;
  /** `danger` = coral, and asks for confirmation first (see `confirm`). */
  tone?: 'danger';
  disabled?: boolean;
  /**
   * For danger actions: the confirmation to show (defaults to "{label}?"), or `false` to skip it.
   * Ignored for other actions.
   */
  confirm?: Partial<ConfirmOptions> | false;
  onSelect: () => void | Promise<void>;
}

/**
 * A bottom sheet of full-width action buttons plus Cancel (row "⋯" menus). The sheet closes
 * first, then the action runs; danger actions are confirmed through useConfirm before running.
 */
export function ActionSheet({
  title,
  actions,
  onClose,
  description,
}: {
  title: ReactNode;
  actions: SheetAction[];
  onClose: () => void;
  /** Optional context under the title, e.g. the transaction's amount and date. */
  description?: ReactNode;
}) {
  const confirm = useConfirm();
  const run = async (a: SheetAction) => {
    onClose();
    if (a.tone === 'danger' && a.confirm !== false) {
      const ok = await confirm({
        title: `${a.label}?`,
        confirmLabel: a.label,
        danger: true,
        ...(a.confirm ?? {}),
      });
      if (!ok) return;
    }
    await a.onSelect();
  };
  return (
    <Sheet title={title} onClose={onClose}>
      {description && <div className="action-sheet-description">{description}</div>}
      <ul className="action-sheet-list">
        {actions.map((a) => (
          <li key={a.label}>
            <button
              type="button"
              className="action-sheet-button"
              data-tone={a.tone}
              aria-label={a.ariaLabel}
              disabled={a.disabled}
              onClick={() => void run(a)}
            >
              {a.icon && <Icon name={a.icon} size={20} />}
              <span className="action-sheet-text">
                <span>{a.label}</span>
                {a.hint && <small>{a.hint}</small>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-lg btn-block action-sheet-cancel" onClick={onClose}>
        Cancel
      </button>
    </Sheet>
  );
}
