/**
 * Segmented control for 2–3 mutually exclusive options ("% of income | Rand amounts").
 * A `role="group"` of `aria-pressed` buttons. Options share the width equally and never
 * scroll, so keep labels short; use chips or a select for more options.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  block = false,
  className = '',
}: {
  /** Accessible name of the group, e.g. "Set goals as". */
  label: string;
  value: T;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  /** Stretch to the container's full width. */
  block?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`segmented ${block ? 'segmented-block' : ''} ${className}`.trim()}
      role="group"
      aria-label={label}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
