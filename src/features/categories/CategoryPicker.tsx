import { useState } from 'react';
import type { BudgetGroup, Category, Workspace } from '@/domain/models';
import { groupIdForCategory } from '@/domain/calculations/buckets';
import { Sheet } from '@/components/Sheet';
import './CategoryPicker.css';

/**
 * Pick a category in a sheet: search, then a radio list grouped by budget group (business
 * categories under "Business", income under "Income"). Replaces per-row <select>s on mobile.
 *
 * ```tsx
 * {picking && (
 *   <CategoryPicker
 *     title={`Category for ${t.description}`}
 *     categories={data.categories}
 *     groups={data.budgetGroups}
 *     kind={t.type === 'income' ? 'income' : 'expense'}
 *     workspace={t.workspace}
 *     value={t.categoryId}
 *     onSelect={(id) => save(t, id)}
 *     onClose={() => setPicking(null)}
 *   />
 * )}
 * ```
 * Selecting calls `onSelect` then `onClose`. Each option is a radio named after the category, so
 * tests can `getByRole('radio', { name: 'Groceries' })`.
 */
export function CategoryPicker({
  title = 'Choose a category',
  categories,
  groups,
  kind,
  workspace,
  value,
  allowNone = true,
  noneLabel = 'No category',
  onSelect,
  onClose,
}: {
  title?: string;
  categories: readonly Category[];
  groups: readonly BudgetGroup[];
  /** Only categories of this kind (expense or income). */
  kind?: Category['kind'];
  /** Only categories usable in this workspace (plus "both"). */
  workspace?: Workspace;
  value: string | null;
  allowNone?: boolean;
  noneLabel?: string;
  onSelect: (categoryId: string | null) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const usable = categories.filter(
    (c) =>
      !c.archived &&
      (!kind || c.kind === kind) &&
      (!workspace || c.workspace === 'both' || c.workspace === workspace) &&
      (!q || c.name.toLowerCase().includes(q)),
  );
  const spending = groups
    .filter((g) => g.kind === 'spending')
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const ids = new Set(spending.map((g) => g.id));
  const sections: { key: string; label: string; items: Category[] }[] = [];
  const byGroup = new Map<string, Category[]>();
  for (const c of usable) {
    const key =
      c.kind === 'income'
        ? c.workspace === 'business'
          ? 'business-income'
          : (groupIdForCategory(c, ids) ?? 'income')
        : c.workspace === 'business' && !c.budgetGroupId
          ? 'business'
          : (groupIdForCategory(c, ids) ?? 'other');
    byGroup.set(key, [...(byGroup.get(key) ?? []), c]);
  }
  const push = (key: string, label: string) => {
    const items = byGroup.get(key);
    if (items?.length) {
      sections.push({ key, label, items: [...items].sort((a, b) => a.name.localeCompare(b.name)) });
    }
  };
  for (const g of spending) push(g.id, g.name);
  push('business', 'Business');
  push('other', 'Not in a group');
  push('income', 'Income');
  push('business-income', 'Business income');

  const choose = (id: string | null) => {
    onSelect(id);
    onClose();
  };
  const radio = (id: string | null, name: string) => (
    <li key={id ?? 'none'}>
      <button
        type="button"
        role="radio"
        aria-checked={value === id}
        className="cat-pick-option"
        onClick={() => choose(id)}
      >
        <span className="cat-pick-name">{name}</span>
        {value === id && (
          <span className="cat-pick-check" aria-hidden="true">
            ✓
          </span>
        )}
      </button>
    </li>
  );

  return (
    <Sheet title={title} onClose={onClose} size="full" initialFocus="input[type=search]">
      <label className="visually-hidden" htmlFor="cat-pick-search">
        Search categories
      </label>
      <input
        id="cat-pick-search"
        type="search"
        className="cat-pick-search"
        placeholder="Search categories"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div role="radiogroup" aria-label={title} className="cat-pick-groups">
        {allowNone && !q && <ul className="cat-pick-list">{radio(null, noneLabel)}</ul>}
        {sections.map((s) => (
          <section key={s.key} className="cat-pick-section">
            <h3 className="cat-pick-heading">{s.label}</h3>
            <ul className="cat-pick-list">{s.items.map((c) => radio(c.id, c.name))}</ul>
          </section>
        ))}
        {sections.length === 0 && <p className="small muted">No categories match “{query}”.</p>}
      </div>
    </Sheet>
  );
}
