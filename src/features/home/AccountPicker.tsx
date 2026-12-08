import { type RefObject, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Account, Transaction } from '@/domain/models';
import { asBudgeted } from '@/domain/calculations/budgetDate';
import {
  type CurrentBalance,
  currentBalance,
  isActual,
  isPending,
  singleAccountBalance,
} from '@/domain/calculations/balances';
import { Badge, Card, CountUpMoney, DateText, Money } from '@/components/ui';
import { Icon } from '@/components/icons';
import { Sheet } from '@/components/Sheet';
import { ListGroup, ListRow } from '@/components/ListRow';
import type { useBuckets } from './useBuckets';

const DEMO_PREFIX = 'Demo · ';

/** The chip's short name: drops a "Demo · " prefix when every open account has it. */
function shortName(account: Account, open: readonly Account[]): string {
  const allDemo = open.every((a) => a.name.startsWith(DEMO_PREFIX));
  return allDemo ? account.name.slice(DEMO_PREFIX.length) : account.name;
}

function accountTag(a: Account): string {
  if (a.workspace === 'business') return 'Business';
  if (!a.includeInSpendable) return 'Savings';
  return 'Personal';
}

/**
 * The account chip under the Home title ("All accounts ▾"). Tapping it opens the "Show account"
 * sheet: a radio list of all spendable accounts, then each open account with its balance and a
 * type tag. Shown only when there's more than one open account.
 */
export function AccountPicker({
  accounts,
  transactions,
  value,
  onChange,
}: {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const active = accounts.filter((a) => a.active);
  if (active.length < 2) return null;
  const chosen = active.find((a) => a.id === value);
  const label = chosen ? shortName(chosen, active) : 'All accounts';
  return (
    <>
      <button
        ref={chipRef}
        type="button"
        className="chip home-chip"
        aria-haspopup="dialog"
        aria-label={`Show account: ${chosen ? chosen.name : 'All accounts'}`}
        onClick={() => setOpen(true)}
      >
        <span className="home-chip-label">{label}</span>
        <Icon name="chevron-down" size={16} />
      </button>
      {open && (
        <AccountSheet
          accounts={active}
          transactions={transactions}
          value={chosen ? chosen.id : ''}
          onChange={onChange}
          onClose={() => setOpen(false)}
          returnFocus={chipRef}
        />
      )}
    </>
  );
}

function AccountSheet({
  accounts,
  transactions,
  value,
  onChange,
  onClose,
  returnFocus,
}: {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  value: string;
  onChange: (id: string) => void;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const all = currentBalance(accounts, transactions);
  const options = [
    {
      id: '',
      name: 'All spendable accounts',
      meta: `${all.accountCount} ${all.accountCount === 1 ? 'account' : 'accounts'}`,
      cents: all.afterPendingCents,
    },
    ...accounts.map((a) => ({
      id: a.id,
      name: a.name,
      meta: accountTag(a),
      cents: singleAccountBalance(a, transactions).afterPendingCents,
    })),
  ];
  return (
    <Sheet
      title="Show account"
      titleStyle="plain"
      onClose={onClose}
      returnFocus={returnFocus}
      initialFocus='input[type="radio"]:checked'
    >
      <div className="account-options" role="radiogroup" aria-label="Show account">
        {options.map((o) => {
          const metaId = `account-option-${o.id || 'all'}`;
          return (
            <label key={o.id || 'all'} className="account-option">
              <input
                type="radio"
                name="home-account"
                value={o.id}
                checked={value === o.id}
                aria-label={o.name}
                aria-describedby={metaId}
                onChange={() => onChange(o.id)}
                // A tap (not an arrow key, which also "clicks" with detail 0) picks and closes.
                onClick={(e) => {
                  if (e.detail > 0) onClose();
                }}
              />
              <span className="account-option-main">
                <span className="account-option-name">{o.name}</span>
                <span className="account-option-meta" id={metaId}>
                  <Badge kind="neutral">{o.meta}</Badge> <Money cents={o.cents} />
                </span>
              </span>
              <span className="account-option-check" aria-hidden="true">
                <Icon name="check" size={18} />
              </span>
            </label>
          );
        })}
      </div>
    </Sheet>
  );
}

/**
 * A savings (not spendable) account on Home: its balance and what moved in and out this period,
 * then its recent moves. Groups don't apply: money moved into savings isn't spending.
 */
export function SavingsAccountView({
  account,
  balance,
  buckets,
}: {
  account: Account;
  balance: CurrentBalance;
  buckets: NonNullable<ReturnType<typeof useBuckets>>;
}) {
  const { period, data } = buckets;
  let inCents = 0;
  let outCents = 0;
  const own = buckets.transactions
    .map(asBudgeted)
    .filter((t) => t.accountId === account.id && (isActual(t) || isPending(t)));
  for (const t of own) {
    if (t.date < period.start || t.date > period.end) continue;
    if (t.amountCents > 0) inCents += t.amountCents;
    else outCents -= t.amountCents;
  }
  const accountName = new Map(data.accounts.map((a) => [a.id, a.name]));
  const otherSide = (t: Transaction) => {
    if (!t.transferId) return null;
    const other = buckets.transactions.find((o) => o.transferId === t.transferId && o.id !== t.id);
    return other ? (accountName.get(other.accountId) ?? null) : null;
  };
  const recent = buckets.transactions
    .filter((t) => t.accountId === account.id && (isActual(t) || isPending(t)))
    .sort((a, b) =>
      a.date === b.date ? (a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1,
    )
    .slice(0, 5);
  return (
    <>
      <Card className="hero home-hero">
        <p className="hero-label">
          Balance <span className="hero-label-note"> · {account.name}</span>
        </p>
        <p className="hero-amount">
          <CountUpMoney
            cents={balance.afterPendingCents}
            countKey={`balance-${account.id}`}
            split
          />
        </p>
        <div className="totals-row">
          <div>
            <span className="totals-label">Moved in</span>
            <Money cents={inCents} />
          </div>
          <div>
            <span className="totals-label">Moved out</span>
            <Money cents={outCents} />
          </div>
          <div>
            <span className="totals-label">Net change</span>
            <Money cents={inCents - outCents} tone signed />
          </div>
        </div>
        <p className="period-explainer hero-sub">
          Since <DateText date={period.start} />. This is a savings account, so money moved in
          counts as saving, not spending.
        </p>
      </Card>

      <ListGroup
        header="Recent moves"
        label="Recent moves"
        className="home-section"
        footer={<Link to={`/transactions?account=${account.id}`}>See its transactions</Link>}
      >
        {recent.length === 0 ? (
          <ListRow title="Nothing moved yet" subtitle="Transfers in and out show here." />
        ) : (
          recent.map((t) => {
            const other = otherSide(t);
            const direction = t.amountCents > 0 ? 'from' : 'to';
            return (
              <ListRow
                key={t.id}
                title={t.description}
                subtitle={
                  <>
                    <DateText date={t.date} />
                    {other && (
                      <>
                        {' '}
                        · {direction} {other}
                      </>
                    )}
                    {t.status === 'pending' && ' · pending'}
                  </>
                }
                trailing={<Money cents={t.amountCents} signed tone={t.amountCents > 0} />}
              />
            );
          })
        )}
      </ListGroup>
    </>
  );
}
