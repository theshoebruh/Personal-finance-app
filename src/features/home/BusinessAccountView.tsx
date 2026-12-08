import { useState } from 'react';
import { useApp } from '@/app/AppContext';
import type { Account } from '@/domain/models';
import type { CurrentBalance } from '@/domain/calculations/balances';
import { businessSummary } from '@/domain/calculations/business';
import {
  BUSINESS_EXPENSE_CATEGORIES,
  BUSINESS_INCOME_CATEGORIES,
  businessIsSetUp,
  setUpBusiness,
} from '@/services/businessService';
import { Card, CountUpMoney, DateText, Empty, Money, useStatus } from '@/components/ui';
import { type ChartColour, Donut } from '@/components/charts';
import { Sheet } from '@/components/Sheet';
import { ListGroup, ListRow } from '@/components/ListRow';
import type { useBuckets } from './useBuckets';
import { SubscriptionsCard } from '../subscriptions/SubscriptionsCard';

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
  const { store, today } = useApp();
  const { run, statusNode } = useStatus();
  const [setupOpen, setSetupOpen] = useState(false);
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
  const spent = s.spendingLines.filter((l) => l.cents > 0);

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
            <span className="totals-label">Money in</span>
            <Money cents={s.moneyInCents} className="positive" />
          </div>
          <div>
            <span className="totals-label">Spent</span>
            <Money cents={s.spentCents} />
          </div>
          <div>
            <span className="totals-label">Left this period</span>
            <Money cents={s.leftCents} tone />
          </div>
        </div>
        <p className="period-explainer hero-sub">
          Since <DateText date={period.start} />. A business account: its spending isn’t in your
          personal groups. Money you move into it shows there as Business funding.
          {s.pendingOutCents > 0 && (
            <>
              {' '}
              Spent includes <Money cents={s.pendingOutCents} /> still pending.
            </>
          )}
        </p>
      </Card>

      {!businessIsSetUp(data.categories) && (
        <ListGroup className="home-section" label={`Set up ${account.name}`}>
          <ListRow
            onClick={() => setSetupOpen(true)}
            hasPopup="dialog"
            icon="business"
            title={`Set up ${account.name}`}
            subtitle="Add its own categories for spending and money in"
          />
        </ListGroup>
      )}
      {setupOpen && (
        <Sheet
          title={`Set up ${account.name}`}
          titleStyle="plain"
          onClose={() => setSetupOpen(false)}
          footer={
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              onClick={() => {
                setSetupOpen(false);
                void run(
                  () => setUpBusiness(store, { name: account.name }),
                  `${account.name} categories added`,
                );
              }}
            >
              Set up {account.name}
            </button>
          }
        >
          <p className="hero-sub">
            Adds {account.name}’s own categories, and a <strong>Business funding</strong> category
            in a {account.name} group on your personal side for money you move into it.
          </p>
          <ListGroup header="Spending categories" className="home-section" headingLevel={3}>
            {BUSINESS_EXPENSE_CATEGORIES.map(([id, name]) => (
              <ListRow key={id} title={name} />
            ))}
          </ListGroup>
          <ListGroup header="Money in" className="home-section" headingLevel={3}>
            {BUSINESS_INCOME_CATEGORIES.map(([id, name]) => (
              <ListRow key={id} title={name} />
            ))}
          </ListGroup>
        </Sheet>
      )}

      <h2 className="section-title">Spending</h2>
      {s.spendingLines.length === 0 ? (
        <Card>
          <Empty title={`Nothing spent from ${account.name} yet`} compact>
            <p className="small muted">Import its statement to see where the money goes.</p>
          </Empty>
        </Card>
      ) : (
        <>
          <ListGroup label={`${account.name} spending`}>
            {s.spendingLines.map((l) => (
              <ListRow
                key={l.key || 'none'}
                to={linkFor(l.key)}
                state={{ fromLabel: 'Home' }}
                leading={
                  <span className={`swatch chart-${colourOf.get(l.key)}`} aria-hidden="true" />
                }
                title={l.name}
                subtitle={`${l.count} ${l.count === 1 ? 'payment' : 'payments'}`}
                trailing={<Money cents={l.cents} />}
              />
            ))}
          </ListGroup>
          {spent.length > 1 && (
            <details className="card home-disclosure">
              <summary>
                See spending as a chart
                <span className="home-disclosure-chevron" aria-hidden="true" />
              </summary>
              <Donut
                segments={spent.map((l) => ({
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
            </details>
          )}
        </>
      )}

      {s.incomeLines.length > 0 && (
        <ListGroup header="Money in" className="home-section">
          {s.incomeLines.map((l) => (
            <ListRow key={l.key || 'none'} title={l.name} trailing={<Money cents={l.cents} />} />
          ))}
        </ListGroup>
      )}
      <SubscriptionsCard data={data} period={period} today={today} accountId={account.id} />
      {statusNode}
    </>
  );
}
