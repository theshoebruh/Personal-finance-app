import { Link } from 'react-router';
import type { Account } from '@/domain/models';
import { asBudgeted } from '@/domain/calculations/budgetDate';
import { type CurrentBalance, isActual, isPending } from '@/domain/calculations/balances';
import { Card, CountUpMoney, DateText, Money } from '@/components/ui';
import type { useBuckets } from './useBuckets';

/** All accounts, or one: shown when there's more than one open account. */
export function AccountPicker({
  accounts,
  value,
  onChange,
}: {
  accounts: readonly Account[];
  value: string;
  onChange: (id: string) => void;
}) {
  const open = accounts.filter((a) => a.active);
  if (open.length < 2) return null;
  return (
    <div className="account-picker" role="group" aria-label="Show account">
      <div className="segmented">
        <button type="button" aria-pressed={value === ''} onClick={() => onChange('')}>
          All
        </button>
        {open.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={value === a.id}
            onClick={() => onChange(a.id)}
          >
            {a.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * A savings (not spendable) account on Home: its balance and what moved in and out this period.
 * Groups don't apply: money moved into savings isn't spending.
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
  const { period } = buckets;
  let inCents = 0;
  let outCents = 0;
  for (const t of buckets.transactions.map(asBudgeted)) {
    if (t.accountId !== account.id || !(isActual(t) || isPending(t))) continue;
    if (t.date < period.start || t.date > period.end) continue;
    if (t.amountCents > 0) inCents += t.amountCents;
    else outCents -= t.amountCents;
  }
  return (
    <Card className="hero">
      <p className="hero-label">
        Balance <span className="hero-label-note"> · {account.name}</span>
      </p>
      <p className="hero-amount">
        <CountUpMoney cents={balance.afterPendingCents} countKey={`balance-${account.id}`} split />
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
          <span className="totals-label">Change this period</span>
          <Money cents={inCents - outCents} />
        </div>
      </div>
      <p className="period-explainer small muted">
        Since <DateText date={period.start} />. This is a savings account, so money moved in counts
        as saving, not spending.{' '}
        <Link to={`/transactions?account=${account.id}`}>See its transactions</Link>
      </p>
    </Card>
  );
}
