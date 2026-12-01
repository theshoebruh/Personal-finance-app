import { Link } from 'react-router';
import { useApp } from '@/app/AppContext';
import type { Account } from '@/domain/models';
import type { CurrentBalance } from '@/domain/calculations/balances';
import { businessSummary } from '@/domain/calculations/business';
import { businessIsSetUp, setUpBusiness } from '@/services/businessService';
import { Alert, Card, CountUpMoney, DateText, Money, useStatus } from '@/components/ui';
import { type ChartColour, Donut } from '@/components/charts';
import type { useBuckets } from './useBuckets';

/** Category colours, in order, for a business's spending chart. */
const COLOURS: ChartColour[] = [1, 2, 3, 4, 5, 6];

/**
 * A business account (like Redline Faith) on Home: what came in, and what it was spent on by the
 * business's own categories, instead of the personal Needs / Wants groups.
 */
export function BusinessAccountView({
  account,
  balance,
  buckets,
}: {
  account: Account;
  balance: CurrentBalance;
  buckets: NonNullable<ReturnType<typeof useBuckets>>;
}) {
  const { store } = useApp();
  const { run, statusNode } = useStatus();
  const { data, period, transactions } = buckets;
  const s = businessSummary({
    account,
    categories: data.categories,
    transactions,
    start: period.start,
    end: period.end,
  });
  const colourOf = new Map(s.spendingLines.map((l, i) => [l.key, COLOURS[i % COLOURS.length]!]));
  const linkFor = (key: string) =>
    key && !key.startsWith('transfer-')
      ? `/transactions?account=${account.id}&category=${key}`
      : `/transactions?account=${account.id}`;

  return (
    <>
      {!businessIsSetUp(data.categories) && (
        <Alert
          tone="info"
          action={
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() =>
                void run(
                  () => setUpBusiness(store, { name: account.name }),
                  `${account.name} categories added`,
                )
              }
            >
              Set up
            </button>
          }
        >
          Add {account.name}’s categories (clothing &amp; garments, prints, editing software, food
          at events, other), and a <strong>Business funding</strong> category in a {account.name}{' '}
          group on your personal side for money you move into it.
        </Alert>
      )}

      <Card className="hero">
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
            <span className="totals-label">Money in</span>
            <Money cents={s.moneyInCents} />
          </div>
          <div>
            <span className="totals-label">Spent</span>
            <Money cents={s.spentCents} />
          </div>
          <div>
            <span className="totals-label">Left this period</span>
            <Money cents={s.leftCents} />
          </div>
        </div>
        <p className="period-explainer small muted">
          Since <DateText date={period.start} />, {account.name} is a business account: its spending
          isn’t in your personal groups. Money you move into it shows there as Business funding.
          {s.pendingOutCents > 0 && (
            <>
              {' '}
              Spent includes <Money cents={s.pendingOutCents} /> still pending.
            </>
          )}
        </p>
        {s.spentCents > 0 && (
          <Donut
            segments={s.spendingLines
              .filter((l) => l.cents > 0)
              .map((l) => ({
                key: l.key || 'none',
                label: l.name,
                cents: l.cents,
                colour: colourOf.get(l.key)!,
              }))}
            totalCents={s.spentCents}
            label={`${account.name} spending by category this period`}
            centreLabel="spent"
            showPercent
          />
        )}
      </Card>

      <h2 className="section-title">Spending</h2>
      {s.spendingLines.length === 0 ? (
        <Card>
          <p className="small muted">
            Nothing spent from {account.name} this period yet. Import its statement to see where the
            money goes.
          </p>
        </Card>
      ) : (
        <Card>
          <ul className="list biz-lines">
            {s.spendingLines.map((l) => (
              <li key={l.key || 'none'}>
                <Link to={linkFor(l.key)} className="biz-line">
                  <span className={`swatch chart-${colourOf.get(l.key)}`} aria-hidden="true" />
                  <span className="biz-line-name">
                    {l.name}
                    <span className="faint small">
                      {' '}
                      · {l.count} {l.count === 1 ? 'payment' : 'payments'}
                    </span>
                  </span>
                  <Money cents={l.cents} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {s.incomeLines.length > 0 && (
        <Card title="Money in">
          <ul className="list">
            {s.incomeLines.map((l) => (
              <li key={l.key || 'none'}>
                <span>{l.name}</span>
                <Money cents={l.cents} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      {statusNode}
    </>
  );
}
