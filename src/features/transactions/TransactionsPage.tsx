import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useApp, useFinanceData } from '@/app/AppContext';
import {
  TRANSACTION_SOURCES,
  TRANSACTION_SOURCE_LABELS,
  TRANSACTION_STATUSES,
  TRANSACTION_STATUS_LABELS,
  TRANSACTION_TYPES,
  TRANSACTION_TYPE_LABELS,
  type Transaction,
} from '@/domain/models';
import { formatDisplayDate } from '@/domain/dates';
import { inView } from '@/domain/calculations/reporting';
import { normaliseText } from '@/domain/calculations/recurring';
import {
  bulkSetCategory,
  deleteTransactionPermanently,
  setTransactionArchived,
} from '@/services/transactionsService';
import { unlinkPayment } from '@/services/planningService';
import { DateText, Empty, Skeleton, SkeletonGroup, SkeletonList, useStatus } from '@/components/ui';
import { Icon } from '@/components/icons';
import { PageHeader } from '@/components/PageHeader';
import { Sheet } from '@/components/Sheet';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { StickyActions } from '@/components/StickyActions';
import { FilterChips, type FilterChip } from '@/components/FilterChips';
import { CategoryPicker } from '@/features/categories/CategoryPicker';
import { AccountOptions, CategoryOptions, categoryFits, lookup } from '../shared';
import { ConvertToTransferPanel, TransactionForm, TransferForm } from './TransactionForms';
import { TxnRow } from './TxnRow';
import { dayLabel, signedAmount } from './txnFormat';
import './transactions.css';

type Sort = 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
const SORT_LABELS: Record<Sort, string> = {
  date_desc: 'Newest first',
  date_asc: 'Oldest first',
  amount_desc: 'Largest amount',
  amount_asc: 'Smallest amount',
};
const isSort = (s: string | null): s is Sort => !!s && s in SORT_LABELS;

/** URL params this page owns (anything else, e.g. Layout's `?new=`, is left alone). */
const FILTER_KEYS = [
  'account',
  'category',
  'type',
  'status',
  'source',
  'from',
  'to',
  'sort',
  'archived',
] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const PAGE_SIZE = 100;

export function TransactionsPage() {
  const { store, today } = useApp();
  // The simple layout has no separate business workspace: Activity lists every account.
  const view = 'combined' as const;
  const data = useFinanceData();
  const { run, statusNode, setStatus } = useStatus();
  const [params, setParams] = useSearchParams();

  // Filters live in the URL (deep links like ?category=__none&status=needs_review) and are
  // written back with `replace`, so changing them doesn't fill the history.
  const accountId = params.get('account') ?? '';
  const categoryId = params.get('category') ?? '';
  const type = params.get('type') ?? '';
  const status = params.get('status') ?? '';
  const source = params.get('source') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const sortParam = params.get('sort');
  const sort: Sort = isSort(sortParam) ? sortParam : 'date_desc';
  const showArchived = params.get('archived') === '1';
  const setFilters = (changes: Partial<Record<FilterKey, string>>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(changes)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );
  const setFilter = (key: FilterKey, value: string) => setFilters({ [key]: value });
  const clearFilters = () => setFilters(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])));

  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPicking, setBulkPicking] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [menuFor, setMenuFor] = useState<Transaction | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [categoryFor, setCategoryFor] = useState<Transaction | null>(null);
  const [convertFor, setConvertFor] = useState<Transaction | null>(null);
  // The row's "⋯" button: sheets opened from its menu return focus there when they close.
  const rowFocus = useRef<HTMLElement | null>(null);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = normaliseText(search);
    const list = data.transactions.filter((t) => {
      if (!showArchived && t.archived) return false;
      if (!inView(t.workspace, view)) return false;
      if (accountId && t.accountId !== accountId) return false;
      if (categoryId === '__none' && (t.categoryId !== null || t.type === 'transfer')) return false;
      if (categoryId && categoryId !== '__none' && t.categoryId !== categoryId) return false;
      if (type && t.type !== type) return false;
      if (status && t.status !== status) return false;
      if (source && t.source !== source) return false;
      if (from && t.date < from) return false;
      if (to && t.date > to) return false;
      if (q) {
        const hay = normaliseText(
          `${t.description} ${t.originalDescription ?? ''} ${t.notes ?? ''}`,
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const dir = sort.endsWith('asc') ? 1 : -1;
    return list.sort((a, b) => {
      if (sort.startsWith('amount'))
        return dir * (Math.abs(a.amountCents) - Math.abs(b.amountCents));
      if (a.date !== b.date) return dir * (a.date < b.date ? -1 : 1);
      return dir * (a.createdAt < b.createdAt ? -1 : 1);
    });
  }, [
    data,
    search,
    view,
    accountId,
    categoryId,
    type,
    status,
    source,
    from,
    to,
    showArchived,
    sort,
  ]);

  if (!data) {
    return (
      <>
        <PageHeader title="Activity" />
        <SkeletonGroup label="Loading your transactions…">
          <Skeleton shape="line" height={48} />
          <SkeletonList rows={7} />
        </SkeletonGroup>
      </>
    );
  }

  const accountsById = lookup(data.accounts);
  const categoriesById = lookup(data.categories);
  const visible = filtered.slice(0, limit);
  const selectable = visible.filter((t) => t.type !== 'transfer');
  const allSelected = selectable.length > 0 && selectable.every((t) => selected.has(t.id));
  // Only offer categories every selected transaction can take (income vs spending, and no
  // business-only categories for personal accounts).
  const selectedTxns = data.transactions.filter((t) => selected.has(t.id));
  const bulkCategories = data.categories.filter((c) =>
    selectedTxns.every((t) => categoryFits(c, t)),
  );
  const mixedSelection =
    selectedTxns.some((t) => t.type === 'income') && selectedTxns.some((t) => t.type !== 'income');
  const hasAccounts = data.accounts.some((a) => a.active);
  const hasAnyTransactions = data.transactions.length > 0;

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  const done = (msg: string) => {
    setEditing(null);
    setConvertFor(null);
    setStatus({ tone: 'success', text: msg });
  };

  const applyCategory = (ids: string[], category: string | null, after?: () => void) =>
    void run(async () => {
      const { updated, skipped, reasons } = await bulkSetCategory(store, ids, category);
      after?.();
      setStatus({
        tone: skipped > 0 ? 'info' : 'success',
        text:
          `Updated ${updated} transaction${updated === 1 ? '' : 's'}` +
          (skipped > 0
            ? `. ${skipped} skipped: ${reasons.join('; ') || 'that category can’t be used for them'}.`
            : ''),
      });
    });

  // ---- Filter chips (read from the URL)
  const categoryName = (id: string) =>
    id === '__none' ? 'Uncategorised' : (categoriesById.get(id)?.name ?? 'Unknown category');
  const chips: FilterChip[] = [];
  const chip = (key: FilterKey, label: string) =>
    chips.push({ key, label, onRemove: () => setFilter(key, '') });
  if (accountId) chip('account', accountsById.get(accountId)?.name ?? 'Unknown account');
  if (categoryId) chip('category', categoryName(categoryId));
  if (type && type in TRANSACTION_TYPE_LABELS)
    chip('type', TRANSACTION_TYPE_LABELS[type as keyof typeof TRANSACTION_TYPE_LABELS]);
  if (status && status in TRANSACTION_STATUS_LABELS)
    chip('status', TRANSACTION_STATUS_LABELS[status as keyof typeof TRANSACTION_STATUS_LABELS]);
  if (source && source in TRANSACTION_SOURCE_LABELS)
    chip('source', TRANSACTION_SOURCE_LABELS[source as keyof typeof TRANSACTION_SOURCE_LABELS]);
  if (from) chip('from', `From ${formatDisplayDate(from)}`);
  if (to) chip('to', `To ${formatDisplayDate(to)}`);
  if (showArchived) chip('archived', 'Including archived');
  const activeCount = chips.length + (sort !== 'date_desc' ? 1 : 0);

  // ---- Rows grouped by day (when sorted by date; one plain list when sorted by amount)
  const byDate = sort.startsWith('date');
  const days: { date: string | null; items: Transaction[] }[] = [];
  for (const t of visible) {
    const last = days[days.length - 1];
    if (last && (!byDate || last.date === t.date)) last.items.push(t);
    else days.push({ date: byDate ? t.date : null, items: [t] });
  }

  // ---- The row "⋯" menu
  function actionsFor(t: Transaction): SheetAction[] {
    const isTransfer = t.type === 'transfer';
    const canCategorise = !isTransfer && t.type !== 'adjustment';
    const canConvert =
      canCategorise && data!.accounts.some((a) => a.active && a.id !== t.accountId);
    const actions: SheetAction[] = [
      {
        label: 'Edit',
        ariaLabel: `Edit ${t.description}`,
        icon: 'edit',
        onSelect: () => setEditing(t),
      },
    ];
    if (canCategorise)
      actions.push({
        label: 'Change category',
        ariaLabel: `Change category for ${t.description}`,
        icon: 'budgets',
        hint: t.categoryId ? categoryName(t.categoryId) : 'Uncategorised',
        onSelect: () => setCategoryFor(t),
      });
    if (canConvert)
      actions.push({
        label: 'Convert to transfer',
        ariaLabel: `Convert ${t.description} to a transfer`,
        icon: 'swap',
        hint: 'Money moved between your own accounts',
        onSelect: () => setConvertFor(t),
      });
    if (t.recurringRuleId && t.recurringOccurrenceDate)
      actions.push({
        label: 'Unlink recurring',
        ariaLabel: `Unlink ${t.description} from its recurring item`,
        icon: 'calendar',
        onSelect: () =>
          void run(async () => {
            await unlinkPayment(store, t.id);
            done('Link removed; the recurring item is matched automatically again.');
          }),
      });
    actions.push({
      label: t.archived ? 'Restore' : 'Archive',
      ariaLabel: `${t.archived ? 'Restore' : 'Archive'} ${t.description}`,
      icon: 'archive',
      hint: t.archived ? undefined : 'Keeps a record, but leaves it out of balances and reports',
      onSelect: () =>
        void run(
          () => setTransactionArchived(store, t.id, !t.archived),
          t.archived ? 'Restored' : 'Archived — it no longer counts in balances or reports',
        ),
    });
    if (t.source === 'manual')
      actions.push({
        label: 'Delete',
        ariaLabel: `Delete ${t.description}`,
        icon: 'trash',
        tone: 'danger',
        confirm: {
          title: isTransfer ? 'Delete both sides of this transfer?' : `Delete “${t.description}”?`,
          message: 'This cannot be undone. Archive it instead to keep a record.',
          confirmLabel: 'Delete',
          danger: true,
        },
        onSelect: () => void run(() => deleteTransactionPermanently(store, t.id), 'Deleted'),
      });
    return actions;
  }

  // ---- The edit sheet's content
  function editContent(txn: Transaction) {
    if (txn.type !== 'transfer' || !txn.transferId) {
      const rule = txn.recurringRuleId
        ? data!.recurringRules.find((r) => r.id === txn.recurringRuleId)
        : undefined;
      return (
        <>
          {txn.recurringRuleId && txn.recurringOccurrenceDate && (
            <div className="txn-linked">
              <p className="small">
                Counts as <strong>{rule?.name ?? 'a recurring item'}</strong> due{' '}
                <DateText date={txn.recurringOccurrenceDate} />, so it isn't deducted twice.
              </p>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  void run(async () => {
                    await unlinkPayment(store, txn.id);
                    done('Link removed; the recurring item is matched automatically again.');
                  })
                }
              >
                Unlink
              </button>
            </div>
          )}
          <TransactionForm
            key={txn.id}
            accounts={data!.accounts}
            categories={data!.categories}
            editing={txn}
            today={today}
            onDone={done}
            onCancel={() => setEditing(null)}
          />
        </>
      );
    }
    const legs = data!.transactions.filter((t) => t.transferId === txn.transferId);
    const out = legs.find((l) => l.amountCents < 0);
    const into = legs.find((l) => l.amountCents > 0);
    return (
      <TransferForm
        key={txn.id}
        accounts={data!.accounts}
        editingTransferId={txn.transferId}
        initial={{
          fromAccountId: out?.accountId ?? '',
          toAccountId: into?.accountId ?? '',
          amountCents: Math.abs(txn.amountCents),
          date: txn.date,
          notes: txn.notes,
        }}
        today={today}
        onDone={done}
        onCancel={() => setEditing(null)}
      />
    );
  }

  const openFilters = () => setFiltersOpen(true);
  const resultsLabel = `${filtered.length} transaction${filtered.length === 1 ? '' : 's'}`;

  return (
    <>
      <PageHeader
        title="Activity"
        trailing={
          hasAnyTransactions ? (
            <div className="txn-bar-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-pressed={selecting}
                onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
              >
                {selecting ? 'Done' : 'Select'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-haspopup="dialog"
                onClick={openFilters}
              >
                Filters{activeCount > 0 ? ` (${activeCount})` : ''}
              </button>
            </div>
          ) : undefined
        }
        accessory={
          hasAnyTransactions ? (
            <div className="txn-accessory">
              <div className="txn-search">
                <Icon name="search" size={18} />
                <label className="visually-hidden" htmlFor="f-search">
                  Search
                </label>
                <input
                  id="f-search"
                  type="search"
                  placeholder="Search descriptions and notes"
                  autoComplete="off"
                  enterKeyHint="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <FilterChips chips={chips} onClearAll={clearFilters} />
            </div>
          ) : undefined
        }
      />

      {statusNode}

      {!hasAccounts && !hasAnyTransactions ? (
        <Empty
          title="Add an account first"
          icon="accounts"
          action={
            <Link className="btn" to="/accounts" state={{ fromLabel: 'Activity' }}>
              Go to Accounts
            </Link>
          }
        >
          <p>Transactions belong to an account. Add one to get started.</p>
        </Empty>
      ) : !hasAnyTransactions ? (
        <Empty
          title="No transactions yet"
          icon="activity"
          action={
            <div className="txn-empty-actions">
              <Link className="btn" to="/transactions?new=1" state={{ newSheetPushed: true }}>
                Add transaction
              </Link>
              <Link className="btn" to="/import" state={{ fromLabel: 'Activity' }}>
                Import statement
              </Link>
            </div>
          }
        >
          <p>Import a bank statement, or add one by hand.</p>
        </Empty>
      ) : (
        <>
          <div className="txn-count-row">
            <button
              type="button"
              className="txn-count"
              aria-haspopup="dialog"
              aria-label={`${resultsLabel}, ${SORT_LABELS[sort].toLowerCase()}. Sort and filter`}
              onClick={openFilters}
            >
              <span aria-live="polite">{resultsLabel}</span>
              <span aria-hidden="true"> · {SORT_LABELS[sort]}</span>
              <Icon name="chevron-down" size={14} />
            </button>
            {selecting && selectable.length > 0 && (
              <label className="check txn-select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() =>
                    setSelected(allSelected ? new Set() : new Set(selectable.map((t) => t.id)))
                  }
                />
                Select all shown
              </label>
            )}
          </div>

          {filtered.length === 0 ? (
            <Empty
              title="No transactions match"
              icon="search"
              action={
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setSearch('');
                    clearFilters();
                  }}
                >
                  Clear filters
                </button>
              }
            >
              <p>Try another search, or clear the filters.</p>
            </Empty>
          ) : (
            <div className="txn-days" role="group" aria-label="Transactions">
              {days.map((day) => {
                const net = day.items
                  .filter((t) => t.type !== 'transfer')
                  .reduce((sum, t) => sum + t.amountCents, 0);
                return (
                  <section key={day.date ?? 'all'} className="txn-day">
                    {day.date && (
                      <h2 className="txn-day-head">
                        <span>{dayLabel(day.date, today)}</span>
                        {net !== 0 && (
                          <span className="txn-day-net num">
                            <span className="visually-hidden">Net </span>
                            {signedAmount(net)}
                          </span>
                        )}
                      </h2>
                    )}
                    <ul className="txn-list-m">
                      {day.items.map((t) => (
                        <TxnRow
                          key={t.id}
                          txn={t}
                          accountName={accountsById.get(t.accountId)?.name ?? 'Unknown account'}
                          categoryName={
                            t.categoryId ? categoriesById.get(t.categoryId)?.name : undefined
                          }
                          showDate={!byDate}
                          selecting={selecting}
                          selectable={t.type !== 'transfer'}
                          selected={selected.has(t.id)}
                          onToggle={() => toggle(t.id)}
                          onOpen={() => {
                            rowFocus.current = document.activeElement as HTMLElement | null;
                            setEditing(t);
                          }}
                          onMore={() => {
                            rowFocus.current = document.activeElement as HTMLElement | null;
                            setMenuFor(t);
                          }}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
              {filtered.length > limit && (
                <button
                  type="button"
                  className="btn btn-block txn-show-more"
                  onClick={() => setLimit((l) => l + PAGE_SIZE)}
                >
                  Show more ({filtered.length - limit} remaining)
                </button>
              )}
            </div>
          )}
        </>
      )}

      {selecting && (
        <StickyActions
          className="txn-bulk"
          label="Bulk actions"
          note={
            mixedSelection ? (
              <span className="txn-bulk-warn">
                {selected.size} selected · You’ve selected income and spending together; select only
                one kind to choose a category.
              </span>
            ) : selected.size > 0 ? (
              `${selected.size} selected`
            ) : (
              'Tap transactions to select them'
            )
          }
        >
          <button
            type="button"
            className="btn btn-primary"
            aria-label="Category for selected"
            aria-haspopup="dialog"
            disabled={selected.size === 0}
            onClick={() => setBulkPicking(true)}
          >
            Category…
          </button>
          <button type="button" className="btn" onClick={stopSelecting}>
            Cancel
          </button>
        </StickyActions>
      )}

      {menuFor && (
        <ActionSheet
          title={menuFor.description}
          description={
            <>
              <span className="num">{signedAmount(menuFor.amountCents)}</span> ·{' '}
              <DateText date={menuFor.date} /> ·{' '}
              {accountsById.get(menuFor.accountId)?.name ?? 'Unknown account'}
            </>
          }
          actions={actionsFor(menuFor)}
          onClose={() => setMenuFor(null)}
        />
      )}

      {editing && (
        <Sheet
          title={editing.type === 'transfer' ? 'Edit transfer' : 'Edit transaction'}
          size="full"
          initialFocus={false}
          returnFocus={rowFocus}
          onClose={() => setEditing(null)}
        >
          {editContent(editing)}
        </Sheet>
      )}

      {convertFor && (
        <Sheet
          title="Convert to transfer"
          returnFocus={rowFocus}
          onClose={() => setConvertFor(null)}
        >
          <ConvertToTransferPanel txn={convertFor} accounts={data.accounts} onDone={done} />
        </Sheet>
      )}

      {categoryFor && (
        <CategoryPicker
          title={`Category for ${categoryFor.description}`}
          categories={data.categories}
          groups={data.budgetGroups}
          kind={categoryFor.type === 'income' ? 'income' : 'expense'}
          workspace={categoryFor.workspace}
          value={categoryFor.categoryId}
          noneLabel="Uncategorised"
          onSelect={(id) => applyCategory([categoryFor.id], id)}
          onClose={() => setCategoryFor(null)}
        />
      )}

      {bulkPicking && (
        <CategoryPicker
          title="Category for selected"
          categories={bulkCategories}
          groups={data.budgetGroups}
          value={null}
          noneLabel="Uncategorised"
          onSelect={(id) => applyCategory([...selected], id, () => setSelected(new Set()))}
          onClose={() => setBulkPicking(false)}
        />
      )}

      {filtersOpen && (
        <Sheet
          title="Filters"
          size="full"
          onClose={() => setFiltersOpen(false)}
          footer={
            <div className="txn-filter-footer">
              <button type="button" className="btn" onClick={clearFilters}>
                Reset
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setFiltersOpen(false)}
              >
                Show {filtered.length} result{filtered.length === 1 ? '' : 's'}
              </button>
            </div>
          }
        >
          <div className="form txn-filters">
            <div className="field">
              <label htmlFor="f-sort">Sort by</label>
              <select
                id="f-sort"
                value={sort}
                onChange={(e) =>
                  setFilter('sort', e.target.value === 'date_desc' ? '' : e.target.value)
                }
              >
                {(Object.keys(SORT_LABELS) as Sort[]).map((s) => (
                  <option key={s} value={s}>
                    {SORT_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="f-account">Account</label>
              <select
                id="f-account"
                value={accountId}
                onChange={(e) => setFilter('account', e.target.value)}
              >
                <option value="">All accounts</option>
                <AccountOptions accounts={data.accounts} includeArchived />
              </select>
            </div>
            <div className="field">
              <label htmlFor="f-cat">Category</label>
              <select
                id="f-cat"
                value={categoryId}
                onChange={(e) => setFilter('category', e.target.value)}
              >
                <option value="">All categories</option>
                <option value="__none">Uncategorised</option>
                <CategoryOptions categories={data.categories} />
              </select>
            </div>
            <div className="txn-form-pair">
              <div className="field">
                <label htmlFor="f-type">Type</label>
                <select
                  id="f-type"
                  value={type}
                  onChange={(e) => setFilter('type', e.target.value)}
                >
                  <option value="">All types</option>
                  {TRANSACTION_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {TRANSACTION_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="f-status">Status</label>
                <select
                  id="f-status"
                  value={status}
                  onChange={(e) => setFilter('status', e.target.value)}
                >
                  <option value="">All statuses</option>
                  {TRANSACTION_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {TRANSACTION_STATUS_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="f-source">Source</label>
              <select
                id="f-source"
                value={source}
                onChange={(e) => setFilter('source', e.target.value)}
              >
                <option value="">All sources</option>
                {TRANSACTION_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {TRANSACTION_SOURCE_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="txn-form-pair">
              <div className="field">
                <label htmlFor="f-from">From date</label>
                <input
                  id="f-from"
                  type="date"
                  value={from}
                  onChange={(e) => setFilter('from', e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="f-to">To date</label>
                <input
                  id="f-to"
                  type="date"
                  value={to}
                  onChange={(e) => setFilter('to', e.target.value)}
                />
              </div>
            </div>
            <label className="check txn-check">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setFilter('archived', e.target.checked ? '1' : '')}
              />
              Show archived
            </label>
          </div>
        </Sheet>
      )}
    </>
  );
}
