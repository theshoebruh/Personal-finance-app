import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useApp } from '@/app/AppContext';
import { GROUP_IDS } from '@/domain/defaults';
import { groupIdForCategory } from '@/domain/calculations/buckets';
import { formatZAR } from '@/domain/money';
import { isActual, isPending } from '@/domain/calculations/balances';
import { setBudgetDate, updateTransaction } from '@/services/transactionsService';
import { budgetDateOf, countsInEarlierPeriod } from '@/domain/calculations/budgetDate';
import { addDays, diffDays } from '@/domain/dates';
import {
  Badge,
  Card,
  CountUpMoney,
  DateText,
  Empty,
  Money,
  Skeleton,
  SkeletonGroup,
  SkeletonList,
  useStatus,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { backToHome, shouldAnimateClick } from '@/app/viewTransition';
import { PageHeader } from '@/components/PageHeader';
import { ListGroup, ListRow } from '@/components/ListRow';
import { FilterChips } from '@/components/FilterChips';
import { Donut, Ring, fraction, percentLabel, shadeOf } from '@/components/charts';
import { CategoryPicker } from '../categories/CategoryPicker';
import { lookup } from '../shared';
import { groupColour, groupHint, useBuckets } from './useBuckets';
import { LeftText, goalText, hasNoGoal, percentText, ringPercent, ringTone } from './HomePage';
import {
  TRANSACTION_SORTS,
  type TransactionSort,
  isTransactionSort,
  sortTransactions,
} from './sortTransactions';
import './home.css';

const SORT_KEY = 'groupTransactionsSort';

function readSort(): TransactionSort {
  try {
    const v = localStorage.getItem(SORT_KEY);
    return isTransactionSort(v) ? v : 'newest';
  } catch {
    return 'newest';
  }
}

export function GroupPage() {
  const { bucket: param } = useParams();
  const { store } = useApp();
  const buckets = useBuckets();
  const { run, statusNode } = useStatus();
  const navigate = useNavigate();
  const [sort, setSortState] = useState<TransactionSort>(readSort);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [pickingFor, setPickingFor] = useState<string | null>(null);
  const setSort = (v: TransactionSort) => {
    setSortState(v);
    try {
      localStorage.setItem(SORT_KEY, v);
    } catch {
      // Storage unavailable (private mode): the choice just isn't remembered.
    }
  };
  if (!buckets) {
    return (
      <SkeletonGroup label="Loading your data…" className="home-skeleton">
        <Skeleton shape="title" width="40%" />
        <Skeleton shape="hero" />
        <SkeletonList rows={4} />
      </SkeletonGroup>
    );
  }
  const line = buckets.summary.lines.find((l) => l.group.id === param);
  if (!line) {
    return (
      <>
        <PageHeader title="Group not found" back={{ to: '/', label: 'Home' }} />
        <Empty title="There's no such group." />
      </>
    );
  }
  const { data, period, summary, account, transactions } = buckets;
  const g = line.group;
  const bucket = g.id;
  const name = g.name;
  const isLeftover = g.kind === 'leftover';
  // Money coming back into the group (e.g. "Transfer from savings") is negative: listed, not drawn.
  const positive = line.categories.filter((c) => c.cents > 0);
  const positiveTotal = positive.reduce((s, c) => s + c.cents, 0);
  const moneyBack = line.categories.filter((c) => c.cents < 0);
  const colour = groupColour(g);
  const hint = groupHint(g);
  const noGoal = hasNoGoal(line);
  const categoriesById = lookup(data.categories);
  const accountsById = lookup(data.accounts);

  const spendingIds = new Set(
    data.budgetGroups.filter((o) => o.kind === 'spending').map((o) => o.id),
  );
  const inThisGroup = (categoryId: string | null) => {
    const cat = categoryId ? categoriesById.get(categoryId) : undefined;
    return !!cat && groupIdForCategory(cat, spendingIds) === g.id;
  };
  type Txn = (typeof data.transactions)[number];
  const isSavings = bucket === GROUP_IDS.savings;
  // Savings also counts transfers from a spendable account into a savings account; their
  // outgoing side is listed here (as the Savings total counts them).
  const intoSavingsAccount = new Map<string, string>();
  if (isSavings) {
    for (const t of transactions) {
      const acc = accountsById.get(t.accountId);
      if (
        t.type === 'transfer' &&
        t.transferId &&
        t.amountCents > 0 &&
        acc &&
        !acc.includeInSpendable
      ) {
        intoSavingsAccount.set(t.transferId, acc.name);
      }
    }
  }
  const isSavingsTransfer = (t: Txn) =>
    isSavings &&
    t.type === 'transfer' &&
    !!t.transferId &&
    isActual(t) &&
    t.amountCents < 0 &&
    !!accountsById.get(t.accountId)?.includeInSpendable &&
    intoSavingsAccount.has(t.transferId);
  const listable = (t: Txn) =>
    isSavingsTransfer(t) ||
    ((isActual(t) || isPending(t)) &&
      (t.type === 'expense' || t.type === 'refund' || t.type === 'income') &&
      inThisGroup(t.categoryId));
  const txns = isLeftover
    ? []
    : transactions.filter((t) => {
        const d = budgetDateOf(t);
        return listable(t) && d >= period.start && d <= period.end;
      });
  // Savings made early this period out of last period's leftover can be counted there instead.
  const lastPeriodDay = addDays(period.start, -1);
  const canMoveBack = (t: Txn) =>
    isSavings && t.amountCents < 0 && t.date >= period.start && diffDays(period.start, t.date) <= 7;
  const movedBack = isLeftover
    ? []
    : transactions.filter(
        (t) =>
          listable(t) &&
          countsInEarlierPeriod(t) &&
          t.date >= period.start &&
          t.date <= period.end &&
          budgetDateOf(t) < period.start,
      );
  const catName = (id: string | null) => (id ? (categoriesById.get(id)?.name ?? '') : '');
  const groupCategories = [...new Set(txns.map((t) => t.categoryId))]
    .filter((id): id is string => !!id)
    .sort((a, b) => catName(a).localeCompare(catName(b)));
  const filter = groupCategories.includes(categoryFilter) ? categoryFilter : '';
  const shown = sortTransactions(
    filter ? txns.filter((t) => t.categoryId === filter) : txns,
    sort,
    catName,
  );
  const picking = pickingFor ? data.transactions.find((t) => t.id === pickingFor) : undefined;

  const recategorise = (t: Txn, categoryId: string | null) =>
    void run(
      () =>
        updateTransaction(store, t.id, {
          categoryId,
          ...(t.status === 'needs_review' ? { status: 'posted' as const } : {}),
        }),
      `${t.description} moved to ${(categoryId && categoriesById.get(categoryId)?.name) || 'no category'}`,
    );

  return (
    <>
      <PageHeader
        title={name}
        subtitle={
          <>
            {hint && <>{hint} · </>}
            {account && <>{account.name} only · </>}
            <DateText date={period.start} /> – <DateText date={period.end} />
          </>
        }
        back={{
          to: '/',
          label: 'Home',
          onLinkClick: (e) => {
            if (!shouldAnimateClick(e)) return;
            e.preventDefault();
            backToHome(navigate, bucket);
          },
        }}
      />

      <Card className={`hero group-hero home-group-hero group-tone-${colour}`}>
        <span className="home-ring home-ring-lg" data-empty={noGoal || undefined}>
          <Ring
            value={
              noGoal ? 0 : fraction(Math.max(0, line.actualCents), Math.max(1, line.targetCents))
            }
            label={
              noGoal
                ? `${name}: ${formatZAR(line.actualCents)} spent, no goal set`
                : `${name}: ${formatZAR(line.actualCents)} of ${formatZAR(line.targetCents)} target`
            }
            size={140}
            thickness={12}
            tone={ringTone(line)}
          >
            {noGoal ? (
              <span className="ring-small">No goal</span>
            ) : (
              <>
                <span className="ring-big">{percentText(ringPercent(line, summary.goalMode))}</span>
                <span className="ring-small">
                  {summary.goalMode === 'amount' ? 'of goal' : 'of income'}
                </span>
              </>
            )}
          </Ring>
        </span>
        <dl className="group-facts">
          <div>
            <dt>{isLeftover ? 'Left over' : 'Spent'}</dt>
            <dd>
              <CountUpMoney cents={line.actualCents} countKey={`group-${bucket}`} />
            </dd>
          </div>
          <div>
            <dt>{summary.goalMode === 'amount' ? 'Goal' : `Goal · ${line.targetPercent}%`}</dt>
            <dd>
              <Money cents={line.targetCents} />
            </dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <LeftText line={line} />
            </dd>
          </div>
        </dl>
        {isSavings && line.categories.length === 0 && summary.savingsTransfersCents > 0 && (
          <p className="hero-sub home-hero-caption">
            <Money cents={summary.savingsTransfersCents} /> moved into savings accounts this period.
          </p>
        )}
      </Card>

      {isLeftover ? (
        <Card title={`How ${name} works`}>
          <p className="small">
            {name} is what’s left after all spending: income <Money cents={summary.incomeCents} /> −
            spent <Money cents={summary.expenseCents} /> = <Money cents={summary.leftCents} />. Your
            goal is to keep{' '}
            {summary.goalMode === 'amount'
              ? goalText(line, 'amount')
              : `${line.targetPercent}% of income`}{' '}
            unspent.
          </p>
        </Card>
      ) : (
        <>
          {positive.length > 0 && (
            <>
              <ListGroup
                header="By category"
                className="home-section"
                footer={
                  (isSavings && summary.savingsTransfersCents > 0) || moneyBack.length > 0 ? (
                    <>
                      {isSavings && summary.savingsTransfersCents > 0 && (
                        <p>
                          Plus <Money cents={summary.savingsTransfersCents} /> moved into savings
                          accounts.
                        </p>
                      )}
                      {moneyBack.map((c) => (
                        <p key={c.categoryId}>
                          Minus <Money cents={-c.cents} /> back out ({c.name}).
                        </p>
                      ))}
                    </>
                  ) : undefined
                }
              >
                {positive.map((c, i) => {
                  const selected = filter === c.categoryId;
                  const canFilter =
                    groupCategories.length > 1 && groupCategories.includes(c.categoryId);
                  const trailing = (
                    <>
                      <span className="home-cat-pct">{percentLabel(c.cents, positiveTotal)}</span>
                      <Money cents={c.cents} />
                    </>
                  );
                  const leading = (
                    <span
                      className="dot"
                      style={{ ['--dot' as string]: shadeOf(colour, i) }}
                      aria-hidden="true"
                    />
                  );
                  return canFilter ? (
                    <ListRow
                      key={c.categoryId}
                      className={selected ? 'home-cat-selected' : undefined}
                      onClick={() => setCategoryFilter(selected ? '' : c.categoryId)}
                      ariaLabel={`${selected ? 'Show all categories' : `Show only ${c.name}`}: ${formatZAR(c.cents)}`}
                      leading={leading}
                      title={c.name}
                      trailing={trailing}
                      chevron={false}
                    />
                  ) : (
                    <ListRow
                      key={c.categoryId}
                      leading={leading}
                      title={c.name}
                      trailing={trailing}
                    />
                  );
                })}
              </ListGroup>
              {positive.length > 1 && (
                <details className="card home-disclosure">
                  <summary>
                    Show chart
                    <span className="home-disclosure-chevron" aria-hidden="true" />
                  </summary>
                  <Donut
                    // Shades of the group's own colour, so the chart reads as this group.
                    segments={positive.map((c, i) => ({
                      key: c.categoryId,
                      label: c.name,
                      cents: c.cents,
                      colour,
                      tint: shadeOf(colour, i),
                    }))}
                    totalCents={positiveTotal}
                    label={`${name} by category`}
                    centreLabel="spent"
                    showPercent
                  />
                </details>
              )}
            </>
          )}

          <section className="home-section" aria-labelledby="group-txns-title">
            <div className="home-section-head">
              <h2 className="section-title" id="group-txns-title">
                Transactions
              </h2>
              <Link className="card-link" to="/categories" state={{ fromLabel: name }}>
                Edit categories
              </Link>
            </div>
            {txns.length > 1 && (
              <div className="home-controls">
                <label className="home-control">
                  <span>Sort</span>
                  <select
                    className="select-sm"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as TransactionSort)}
                  >
                    {Object.entries(TRANSACTION_SORTS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {groupCategories.length > 1 && (
                  <label className="home-control">
                    <span>Category</span>
                    <select
                      className="select-sm"
                      value={filter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                    >
                      <option value="">All categories</option>
                      {groupCategories.map((id) => (
                        <option key={id} value={id}>
                          {catName(id)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}
            <FilterChips
              chips={
                filter
                  ? [
                      {
                        key: 'category',
                        label: catName(filter),
                        onRemove: () => setCategoryFilter(''),
                      },
                    ]
                  : []
              }
              onClearAll={() => setCategoryFilter('')}
            />
            {txns.length === 0 ? (
              <Card>
                <Empty
                  title={`Nothing in ${name} yet this period.`}
                  action={
                    <Link className="btn" to="/transactions" state={{ fromLabel: name }}>
                      Go to Activity
                    </Link>
                  }
                />
              </Card>
            ) : (
              <ul className="list-group txn-cat-list">
                {shown.map((t) => {
                  const cat = catName(t.categoryId);
                  return (
                    <li key={t.id} className="list-group-item group-txn">
                      <div className="group-txn-row">
                        <div className="group-txn-main">
                          <div className="title">{t.description}</div>
                          <div className="meta">
                            <DateText date={t.date} /> · {accountsById.get(t.accountId)?.name ?? ''}
                          </div>
                        </div>
                        <Money cents={-t.amountCents} className="group-txn-amount" />
                      </div>
                      <div className="group-txn-foot">
                        {t.type === 'transfer' ? (
                          <span className="group-txn-note">
                            Moved to {intoSavingsAccount.get(t.transferId ?? '') ?? 'savings'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="group-cat-pill"
                            aria-haspopup="dialog"
                            aria-label={`Category for ${t.description}: ${cat || 'No category'}`}
                            onClick={() => setPickingFor(t.id)}
                          >
                            <span className="group-cat-pill-label">{cat || 'No category'}</span>
                            <Icon name="chevron-down" size={14} />
                          </button>
                        )}
                        {t.status === 'pending' && <Badge kind="pending">Pending</Badge>}
                        {canMoveBack(t) && (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost group-txn-action"
                            aria-label={`${t.description}: from last period’s leftover`}
                            onClick={() =>
                              void run(
                                () => setBudgetDate(store, t.id, lastPeriodDay),
                                `${formatZAR(-t.amountCents)} now counts in last period`,
                              )
                            }
                          >
                            From last period’s leftover
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {movedBack.length > 0 && (
            <ListGroup
              header="Counted in last period"
              className="home-section"
              footer="Made from last period’s leftover, so not in this period’s totals."
            >
              {movedBack.map((t) => (
                <ListRow
                  key={t.id}
                  title={t.description}
                  subtitle={
                    <>
                      <DateText date={t.date} /> · <Money cents={-t.amountCents} />
                    </>
                  }
                  trailing={
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Count ${t.description} in this period`}
                      onClick={() =>
                        void run(
                          () => setBudgetDate(store, t.id, null),
                          `${formatZAR(-t.amountCents)} counts in this period again`,
                        )
                      }
                    >
                      Count here
                    </button>
                  }
                />
              ))}
            </ListGroup>
          )}
        </>
      )}
      {picking && (
        <CategoryPicker
          title={`Category for ${picking.description}`}
          categories={data.categories}
          groups={data.budgetGroups}
          kind={picking.type === 'income' ? 'income' : 'expense'}
          workspace={picking.workspace}
          value={picking.categoryId}
          onSelect={(id) => {
            if (id !== picking.categoryId) recategorise(picking, id);
          }}
          onClose={() => setPickingFor(null)}
        />
      )}
      {statusNode}
    </>
  );
}
