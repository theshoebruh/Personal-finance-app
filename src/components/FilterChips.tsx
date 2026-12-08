import { Icon } from './icons';

export interface FilterChip {
  /** Stable key, e.g. the URL param name. */
  key: string;
  /** What the filter is, e.g. "Uncategorised" or "Capitec main". */
  label: string;
  onRemove: () => void;
}

/**
 * The active filters as a wrapping row of removable chips, plus "Clear all" when there are two
 * or more. Renders nothing when no filter is active. Each chip is a button named
 * "Remove filter: {label}".
 */
export function FilterChips({
  chips,
  onClearAll,
  label = 'Active filters',
}: {
  chips: FilterChip[];
  /** Shown when two or more chips are active. */
  onClearAll?: () => void;
  label?: string;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="removable-chips" role="group" aria-label={label}>
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          className="chip chip-removable"
          aria-label={`Remove filter: ${c.label}`}
          onClick={c.onRemove}
        >
          <span className="chip-label">{c.label}</span>
          <Icon name="close" size={14} />
        </button>
      ))}
      {onClearAll && chips.length > 1 && (
        <button type="button" className="chip chip-clear" onClick={onClearAll}>
          Clear all
        </button>
      )}
    </div>
  );
}
