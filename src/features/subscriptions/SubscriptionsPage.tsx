import { useState, type CSSProperties, type FormEvent } from 'react';
import { useApp } from '@/app/AppContext';
import type { FinanceData } from '@/app/AppContext';
import { groupIdForCategory } from '@/domain/calculations/buckets';
import {
  type SubscriptionRow,
  type SubscriptionState,
  subscriptionRows,
  billsForAccount,
  subscriptionTotals,
  suggestSubscriptions,
} from '@/domain/calculations/subscriptions';
import { centsToDecimalString, parseAmountToCents } from '@/domain/money';
import type { BudgetGroup, RecurringRule } from '@/domain/models';
import { deleteRecurringRule, setOccurrenceSettled } from '@/services/planningService';
import {
  type SubscriptionInput,
  addSuggestedSubscriptions,
  saveSubscription,
  setSubscriptionActive,
} from '@/services/subscriptionsService';
import { Badge, DateText, Empty, Field, Loading, Money, useStatus } from '@/components/ui';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { Icon } from '@/components/icons';
import { PageHeader } from '@/components/PageHeader';
import { Sheet } from '@/components/Sheet';
import { StickyActions } from '@/components/StickyActions';
import { CategoryPicker } from '../categories/CategoryPicker';
import { AccountPicker } from '../home/AccountPicker';
import { groupColour, useBuckets } from '../home/useBuckets';
import './subscriptions.css';

type Run = ReturnType<typeof useStatus>['run'];

const FREQUENCY_WORDS: Record<SubscriptionInput['frequency'], string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

/** Suggestions shown before "Show all". */
const SUGGESTIONS_SHOWN = 3;

const frequencyWord = (r: RecurringRule) =>
  r.frequency === 'weekly' || r.frequency === 'monthly' || r.frequency === 'yearly'
    ? FREQUENCY_WORDS[r.frequency]
    : r.frequency;

/** The group swatch colour as a `.dot` custom property. */
const dotStyle = (g: BudgetGroup) =>
  ({ '--dot': `var(--chart-${groupColour(g)})` }) as CSSProperties;

/** The group an item's category counts in, for the label and colour. */
function useGroupOf(data: FinanceData) {
  const spending = data.budgetGroups.filter((g) => g.kind === 'spending');
  const ids = new Set(spending.map((g) => g.id));
  const byId = new Map(spending.map((g) => [g.id, g]));
  const cats = new Map(data.categories.map((c) => [c.id, c]));
  return (categoryId: string | undefined): BudgetGroup | null => {
    const cat = categoryId ? cats.get(categoryId) : undefined;
    const gid = cat ? groupIdForCategory(cat, ids) : null;
    return gid ? (byId.get(gid) ?? null) : null;
  };
}

const formatShort = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });

function StatusBadge({ row }: { row: SubscriptionRow }) {
  switch (row.state) {
    case 'paid':
      return (
        <Badge kind="paid">
          Paid{row.transaction && <> {formatShort(row.transaction.date)}</>}
        </Badge>
      );
    case 'pending':
      return <Badge kind="pending">Pending</Badge>;
    case 'marked_paid':
      return <Badge kind="paid">Marked paid</Badge>;
    case 'due':
      return <Badge kind="due">Due {row.dueDate && formatShort(row.dueDate)}</Badge>;
    case 'late':
      return <Badge kind="late">Not seen yet</Badge>;
    case 'not_due':
      return <Badge kind="neutral">Not due this period</Badge>;
    case 'paused':
      return <Badge kind="neutral">Paused</Badge>;
  }
}

function GroupLabel({ group }: { group: BudgetGroup | null }) {
  return group ? (
    <span className="bill-group">
      <span className="dot" style={dotStyle(group)} aria-hidden="true" /> {group.name}
    </span>
  ) : (
    <span>no group</span>
  );
}

/** The account a new bill starts on: the one shown on Bills, else the first personal spendable one. */
function defaultBillAccount(data: FinanceData, shown: string | null): string {
  const open = data.accounts.filter((a) => a.active);
  return (
    (shown && open.some((a) => a.id === shown) ? shown : null) ??
    open.find((a) => a.workspace === 'personal' && a.includeInSpendable)?.id ??
    open[0]?.id ??
    ''
  );
}

function SubscriptionForm({
  data,
  rule,
  today,
  shownAccountId,
  onDone,
  onClose,
}: {
  data: FinanceData;
  rule: RecurringRule | null;
  today: string;
  /** The account Bills is showing, used as a new bill's account. */
  shownAccountId: string | null;
  onDone: (msg: string) => void;
  onClose: () => void;
}) {
  const openAccounts = data.accounts.filter((a) => a.active || a.id === rule?.accountId);
  const [accountId, setAccountId] = useState(
    rule ? (rule.accountId ?? '') : defaultBillAccount(data, shownAccountId),
  );
  const account = data.accounts.find((a) => a.id === accountId);
  const workspace = account?.workspace ?? 'personal';
  const { store } = useApp();
  const [name, setName] = useState(rule?.name ?? '');
  const [amount, setAmount] = useState(rule ? centsToDecimalString(rule.amountCents) : '');
  const [frequency, setFrequency] = useState<SubscriptionInput['frequency']>(
    rule && (rule.frequency === 'weekly' || rule.frequency === 'yearly')
      ? rule.frequency
      : 'monthly',
  );
  const [dueDate, setDueDate] = useState(rule?.startDate ?? today);
  const [categoryId, setCategoryId] = useState(rule?.categoryId ?? '');
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groupOf = useGroupOf(data);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const cents = parseAmountToCents(amount);
    if (!name.trim()) return setError('Give it a name');
    if (cents === null || cents <= 0) return setError('Enter an amount greater than zero');
    if (!dueDate) return setError('Choose a due date');
    try {
      await saveSubscription(store, {
        ...(rule ? { id: rule.id } : {}),
        name,
        amountCents: cents,
        frequency,
        dueDate,
        categoryId: categoryId || null,
        accountId: accountId || null,
      });
      onDone(rule ? `${name.trim()} updated` : `${name.trim()} added`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const id = rule?.id ?? 'new';
  const formId = `sub-form-${id}`;
  const category = data.categories.find((c) => c.id === categoryId);
  const group = groupOf(categoryId || undefined);
  return (
    <Sheet
      title={rule ? `Edit ${rule.name}` : 'Add a bill'}
      onClose={onClose}
      size="full"
      footer={
        <button type="submit" form={formId} className="btn btn-primary btn-lg btn-block">
          {rule ? 'Save changes' : 'Add to list'}
        </button>
      }
    >
      <form
        id={formId}
        className="bill-form"
        aria-label={rule ? `Edit ${rule.name}` : 'Add a subscription'}
        onSubmit={(e) => void submit(e)}
      >
        <Field label="Name" htmlFor={`sub-name-${id}`}>
          <input
            id={`sub-name-${id}`}
            value={name}
            placeholder="e.g. ChatGPT, Netflix, Rent"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="bill-form-pair">
          <Field label="Amount (R)" htmlFor={`sub-amount-${id}`}>
            <input
              id={`sub-amount-${id}`}
              inputMode="decimal"
              value={amount}
              placeholder="0,00"
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="How often" htmlFor={`sub-freq-${id}`}>
            <select
              id={`sub-freq-${id}`}
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as SubscriptionInput['frequency'])}
            >
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
              <option value="weekly">Weekly</option>
            </select>
          </Field>
        </div>
        <Field
          label="Date it goes off"
          htmlFor={`sub-date-${id}`}
          hint="When it last went off (or the first date, if it hasn’t started yet)."
        >
          <input
            id={`sub-date-${id}`}
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </Field>
        <Field
          label="Account"
          htmlFor={`sub-account-${id}`}
          hint="Only payments from this account count, and it shows under this account."
        >
          <select
            id={`sub-account-${id}`}
            value={accountId}
            onChange={(e) => {
              const next = data.accounts.find((a) => a.id === e.target.value);
              const cat = data.categories.find((c) => c.id === categoryId);
              // A business account uses business categories, and the other way round.
              if (cat && next && cat.workspace !== 'both' && cat.workspace !== next.workspace) {
                setCategoryId('');
              }
              setAccountId(e.target.value);
            }}
          >
            {!accountId && <option value="">Any account</option>}
            {openAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="field">
          <span className="bill-form-label" id={`sub-cat-label-${id}`}>
            Category
          </span>
          <button
            type="button"
            className="bill-cat-button"
            aria-haspopup="dialog"
            aria-label={`Category: ${category?.name ?? 'No category'}`}
            onClick={() => setPicking(true)}
          >
            <span className="bill-cat-name">{category?.name ?? 'No category'}</span>
            {group && <GroupLabel group={group} />}
            <Icon name="chevron-right" size={16} />
          </button>
          <span className="hint">Decides whether it counts as a Need, Want, …</span>
        </div>
        {error && (
          <p className="small negative" role="alert">
            {error}
          </p>
        )}
      </form>
      {picking && (
        <CategoryPicker
          title="Category"
          categories={data.categories}
          groups={data.budgetGroups}
          kind="expense"
          workspace={workspace}
          value={categoryId || null}
          onSelect={(cid) => setCategoryId(cid ?? '')}
          onClose={() => setPicking(false)}
        />
      )}
    </Sheet>
  );
}

function ItemRow({
  row,
  group,
  run,
  onOpen,
}: {
  row: SubscriptionRow;
  group: BudgetGroup | null;
  run: Run;
  onOpen: () => void;
}) {
  const { store } = useApp();
  const r = row.rule;
  const canMarkPaid = (row.state === 'due' || row.state === 'late') && row.dueDate;
  return (
    <li className="list-group-item bill-item" data-state={row.state}>
      <button type="button" className="list-row bill-row" aria-haspopup="dialog" onClick={onOpen}>
        <span className="list-row-main">
          <span className="list-row-title">{r.name}</span>
          <span className="list-row-sub bill-meta">
            <StatusBadge row={row} />
            {canMarkPaid && (
              <>
                {' '}
                <Money cents={r.amountCents} />
              </>
            )}
            {row.state === 'late' && row.dueDate && <> · was due {formatShort(row.dueDate)}</>}
            {row.state === 'not_due' && row.nextDue && <> · next {formatShort(row.nextDue)}</>}
            {/* Rows with a Mark paid button are narrower: the frequency is in the row's sheet. */}
            {!canMarkPaid && <> · {frequencyWord(r)}</>}
            {' · '}
            <GroupLabel group={group} />
          </span>
        </span>
        {!canMarkPaid && (
          <span className="list-row-trail">
            <Money cents={r.amountCents} />
          </span>
        )}
      </button>
      {canMarkPaid && (
        <button
          type="button"
          className="btn btn-sm bill-quick"
          onClick={() =>
            void run(
              () => setOccurrenceSettled(store, r.id, row.dueDate!, true),
              `${r.name} marked as paid`,
            )
          }
        >
          Mark paid
        </button>
      )}
    </li>
  );
}

function rowActions(
  row: SubscriptionRow,
  store: ReturnType<typeof useApp>['store'],
  run: Run,
  onEdit: () => void,
): SheetAction[] {
  const r = row.rule;
  const actions: SheetAction[] = [];
  if ((row.state === 'due' || row.state === 'late') && row.dueDate) {
    actions.push({
      label: 'Mark paid',
      icon: 'check',
      onSelect: () =>
        void run(
          () => setOccurrenceSettled(store, r.id, row.dueDate!, true),
          `${r.name} marked as paid`,
        ),
    });
  }
  if (row.state === 'marked_paid' && row.dueDate) {
    actions.push({
      label: 'Undo paid',
      icon: 'swap',
      onSelect: () =>
        void run(
          () => setOccurrenceSettled(store, r.id, row.dueDate!, false),
          `${r.name} no longer marked paid`,
        ),
    });
  }
  actions.push(
    { label: 'Edit', ariaLabel: `Edit ${r.name}`, icon: 'edit', onSelect: onEdit },
    {
      label: r.active ? 'Pause' : 'Resume',
      icon: r.active ? 'pause' : 'play',
      onSelect: () =>
        void run(
          () => setSubscriptionActive(store, r.id, !r.active),
          r.active ? `${r.name} paused` : `${r.name} resumed`,
        ),
    },
    {
      label: 'Delete',
      ariaLabel: `Delete ${r.name}`,
      icon: 'trash',
      tone: 'danger',
      confirm: {
        title: `Delete ${r.name}?`,
        message: 'It comes off the list. Your transactions aren’t touched.',
        confirmLabel: 'Delete',
      },
      onSelect: async () => {
        await run(() => deleteRecurringRule(store, r.id), `${r.name} deleted`);
      },
    },
  );
  return actions;
}

export function SubscriptionsPage() {
  const { store, today } = useApp();
  const buckets = useBuckets();
  const { run, statusNode } = useStatus();
  const [editing, setEditing] = useState<RecurringRule | 'new' | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [allSuggestions, setAllSuggestions] = useState(false);
  const data = buckets?.data;
  const groupOf = useGroupOf(
    data ?? ({ budgetGroups: [], categories: [] } as unknown as FinanceData),
  );
  if (!buckets || !data) return <Loading />;
  const { period, account, setAccountId } = buckets;
  const shownId = account?.id ?? null;

  // The account chosen on Home (shared with Home and the group pages): its bills only, or all.
  const allRows = subscriptionRows(data.recurringRules, data.transactions, period, today);
  const rows = billsForAccount(allRows, shownId);
  const order: SubscriptionState[] = [
    'late',
    'due',
    'pending',
    'paid',
    'marked_paid',
    'not_due',
    'paused',
  ];
  const sorted = [...rows].sort(
    (a, b) =>
      order.indexOf(a.state) - order.indexOf(b.state) ||
      (a.dueDate ?? a.nextDue ?? '').localeCompare(b.dueDate ?? b.nextDue ?? '') ||
      a.rule.name.localeCompare(b.rule.name),
  );
  const totals = subscriptionTotals(rows);
  const suggestions = suggestSubscriptions(
    data.recurringRules,
    data.transactions,
    data.categories,
    today,
    shownId ?? undefined,
  );
  // "All": one list per account (bills with no account last), when bills are on more than one.
  const accountName = (id: string | undefined) =>
    id ? (data.accounts.find((a) => a.id === id)?.name ?? 'Closed account') : 'Any account';
  const sections: { key: string; title: string; rows: SubscriptionRow[] }[] = [];
  for (const row of sorted) {
    const key = shownId ? 'one' : (row.rule.accountId ?? '');
    let section = sections.find((s) => s.key === key);
    if (!section) {
      section = { key, title: accountName(row.rule.accountId), rows: [] };
      sections.push(section);
    }
    section.rows.push(row);
  }
  sections.sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.title.localeCompare(b.title)));
  const showSectionTitles = !shownId && sections.length > 1;
  const suggestionAccount = (id: string) =>
    !shownId && new Set(suggestions.map((s) => s.accountId)).size > 1 ? accountName(id) : null;
  const shownSuggestions = allSuggestions ? suggestions : suggestions.slice(0, SUGGESTIONS_SHOWN);

  // Monthly cost per group.
  const perGroup = new Map<string, { group: BudgetGroup | null; cents: number }>();
  for (const r of rows) {
    if (r.state === 'paused') continue;
    const g = groupOf(r.rule.categoryId);
    const key = g?.id ?? '';
    const e = perGroup.get(key) ?? { group: g, cents: 0 };
    e.cents += r.monthlyCents;
    perGroup.set(key, e);
  }
  const periodCents = totals.paidCents + totals.toComeCents;
  const paidShare = periodCents > 0 ? Math.round((totals.paidCents / periodCents) * 100) : 0;
  const menuRow = menuFor ? rows.find((r) => r.rule.id === menuFor) : undefined;

  return (
    <>
      <PageHeader
        title="Bills"
        subtitle={
          <>
            This period · {formatShort(period.start)} – {formatShort(period.end)}
          </>
        }
        accessory={
          <div className="chip-row bills-chips">
            <AccountPicker
              accounts={data.accounts}
              transactions={data.transactions}
              value={shownId ?? ''}
              onChange={setAccountId}
            />
          </div>
        }
      />

      {rows.length > 0 && (
        <section className="card bills-summary" aria-label="Summary">
          <dl className="bills-totals">
            <div>
              <dt>A month</dt>
              <dd>
                <Money cents={totals.monthlyCents} />
              </dd>
            </div>
            <div>
              <dt>Paid this period</dt>
              <dd>
                <Money cents={totals.paidCents} />
              </dd>
            </div>
            <div>
              <dt>Still to come</dt>
              <dd>
                <Money cents={totals.toComeCents} />
              </dd>
            </div>
          </dl>
          {periodCents > 0 && (
            <div
              className="bills-progress"
              role="img"
              aria-label={`${paidShare}% of this period’s bills paid`}
            >
              <span style={{ width: `${paidShare}%` }} />
            </div>
          )}
          {perGroup.size > 0 && (
            <ul className="bills-groups" aria-label="A month by group">
              {[...perGroup.values()]
                .sort((a, b) => b.cents - a.cents)
                .map(({ group, cents }) => (
                  <li key={group?.id ?? 'none'}>
                    {group && <span className="dot" style={dotStyle(group)} aria-hidden="true" />}
                    {group?.name ?? 'No group'} <Money cents={cents} />
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}

      <section className="bills-section" aria-labelledby="bills-list-title">
        <h2 className="bills-section-title" id="bills-list-title">
          Your list
        </h2>
        {rows.length === 0 ? (
          <div className="card">
            <Empty
              title={account ? `No bills for ${account.name} yet.` : 'Nothing on your list yet.'}
              icon="bills"
            >
              <p className="small muted">
                Add the subscriptions and bills you want to keep an eye on, like ChatGPT, Netflix or
                rent. Each one shows whether this period’s payment has gone through.
              </p>
            </Empty>
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.key} className="bills-account">
              {showSectionTitles && <h3 className="bills-account-title">{section.title}</h3>}
              <ul
                className="list-group bills-list"
                aria-label={showSectionTitles ? `${section.title} bills` : undefined}
              >
                {section.rows.map((row) => (
                  <ItemRow
                    key={row.rule.id}
                    row={row}
                    group={groupOf(row.rule.categoryId)}
                    run={run}
                    onOpen={() => setMenuFor(row.rule.id)}
                  />
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      {suggestions.length > 0 && (
        <section className="bills-section" aria-labelledby="bills-found-title">
          <div className="bills-section-head">
            <h2 className="bills-section-title" id="bills-found-title">
              Found in your transactions
            </h2>
            {suggestions.length > 1 && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() =>
                  void run(
                    () => addSuggestedSubscriptions(store, suggestions),
                    `${suggestions.length} subscriptions added`,
                  )
                }
              >
                Add all
              </button>
            )}
          </div>
          <ul className="list-group">
            {shownSuggestions.map((s) => (
              <li key={s.key} className="list-group-item">
                <div className="list-row">
                  <span className="list-row-main">
                    <span className="list-row-title">{s.name}</span>
                    <span className="list-row-sub">
                      <Money cents={s.amountCents} /> · last paid <DateText date={s.lastDate} />
                      {s.count > 1 && <> · {s.count} times</>}
                      {suggestionAccount(s.accountId) && <> · {suggestionAccount(s.accountId)}</>}
                    </span>
                  </span>
                  <span className="list-row-trail">
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Add ${s.name}`}
                      onClick={() =>
                        void run(() => addSuggestedSubscriptions(store, [s]), `${s.name} added`)
                      }
                    >
                      Add
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {suggestions.length > SUGGESTIONS_SHOWN && (
            <button
              type="button"
              className="btn btn-sm btn-ghost bills-show-all"
              aria-expanded={allSuggestions}
              onClick={() => setAllSuggestions((v) => !v)}
            >
              {allSuggestions ? 'Show fewer' : `Show all ${suggestions.length}`}
            </button>
          )}
          <p className="bills-footnote">
            Payments in a subscription category that aren’t on your list yet. They’re added as
            monthly; edit any that aren’t.
          </p>
        </section>
      )}

      <details className="bills-about">
        <summary>How payments are matched</summary>
        <p>
          A payment counts as this period’s when a transaction in the same category (or with the
          same name) is within 10% of the amount and 5 days of the due date. Use “Mark paid” for
          anything paid another way.
        </p>
      </details>

      <StickyActions>
        <button
          type="button"
          className="btn btn-primary"
          aria-haspopup="dialog"
          onClick={() => setEditing('new')}
        >
          Add a bill
        </button>
      </StickyActions>

      {menuRow && (
        <ActionSheet
          title={menuRow.rule.name}
          description={
            <p className="bills-sheet-desc">
              <StatusBadge row={menuRow} /> <Money cents={menuRow.rule.amountCents} /> ·{' '}
              {frequencyWord(menuRow.rule)} ·{' '}
              <GroupLabel group={groupOf(menuRow.rule.categoryId)} />
            </p>
          }
          onClose={() => setMenuFor(null)}
          actions={rowActions(menuRow, store, run, () => setEditing(menuRow.rule))}
        />
      )}

      {editing && (
        <SubscriptionForm
          key={editing === 'new' ? 'new' : editing.id}
          data={data}
          rule={editing === 'new' ? null : editing}
          today={today}
          shownAccountId={shownId}
          onDone={(msg) =>
            void run(async () => {
              setEditing(null);
            }, msg)
          }
          onClose={() => setEditing(null)}
        />
      )}
      {statusNode}
    </>
  );
}
