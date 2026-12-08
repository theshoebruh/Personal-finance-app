import { useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { useApp, useFinanceData } from '@/app/AppContext';
import { spendingByCategory, summariseIncomeExpenses } from '@/domain/calculations/reporting';
import { buildDashboard } from '@/domain/calculations/dashboard';
import { categoryBreakdown } from '@/domain/calculations/breakdown';
import { addMonths, endOfMonth, formatDisplayDate, startOfMonth } from '@/domain/dates';
import { Card, Empty, Loading, Money } from '@/components/ui';
import { isGoalToReach } from '@/domain/calculations/buckets';
import { useBuckets } from '../home/useBuckets';
import { PageHeader } from '@/components/PageHeader';
import { Segmented } from '@/components/Segmented';
import { ListGroup, ListRow } from '@/components/ListRow';
import {
  BudgetBars,
  Donut,
  IncomeSpendingBars,
  percentLabel,
  type ChartColour,
} from '@/components/charts';
import { lookup } from '../shared';
import './reports.css';

const monthLabel = new Intl.DateTimeFormat('en-ZA', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthShort = new Intl.DateTimeFormat('en-ZA', { month: 'short', timeZone: 'UTC' });

type ReportView = 'trend' | 'categories' | 'goals';
const VIEWS: { value: ReportView; label: string }[] = [
  { value: 'trend', label: 'Trend' },
  { value: 'categories', label: 'Categories' },
  { value: 'goals', label: 'Goals' },
];
type Span = '6' | '12';
/** Even when the earlier months are empty, show at least this many so the trend has context. */
const MIN_MONTHS = 3;

export function ReportsPage() {
  const { today } = useApp();
  // The simple layout has no separate business workspace: reports cover all accounts.
  const view = 'combined' as const;
  const buckets = useBuckets();
  const data = useFinanceData();
  const [tab, setTab] = useState<ReportView>('trend');
  const [span, setSpan] = useState<Span>('6');

  const model = useMemo(
    () =>
      data
        ? buildDashboard({
            today,
            view,
            settings: data.settings,
            accounts: data.accounts,
            transactions: data.transactions,
            recurringRules: data.recurringRules,
            budgets: data.budgets,
            categories: data.categories,
            goals: data.goals,
            goalContributions: data.goalContributions,
          })
        : null,
    [data, today, view],
  );

  if (!data || !model || !buckets) return <Loading />;

  if (data.transactions.length === 0) {
    return (
      <>
        <PageHeader title="Reports" />
        <Card>
          <Empty
            title="Import a statement to see reports"
            icon="reports"
            action={
              <Link className="btn" to="/import" state={{ fromLabel: 'Reports' }}>
                Import statement
              </Link>
            }
          >
            <p>Reports show your income, spending and goals from posted transactions.</p>
          </Empty>
        </Card>
      </>
    );
  }

  const thisMonth = startOfMonth(today);
  const count = Number(span);
  // Oldest first, so the bars read left to right.
  const allBars = Array.from({ length: count }, (_, i) =>
    addMonths(thisMonth, i - (count - 1)),
  ).map((m) => {
    const s = summariseIncomeExpenses(data.transactions, view, m, endOfMonth(m));
    const date = new Date(`${m}T00:00:00Z`);
    return {
      key: m,
      label: monthShort.format(date),
      longLabel: monthLabel.format(date),
      incomeCents: s.incomeCents,
      spendingCents: s.netExpenseCents,
      netCents: s.netCents,
    };
  });
  // Skip the empty months before the first one with data (keeping a few for context).
  const firstWithData = allBars.findIndex((b) => b.incomeCents !== 0 || b.spendingCents !== 0);
  const bars =
    firstWithData < 0
      ? allBars.slice(-MIN_MONTHS)
      : allBars.slice(Math.min(firstWithData, Math.max(0, allBars.length - MIN_MONTHS)));

  const cats = lookup(data.categories);
  const thisMonthLabel = monthLabel.format(new Date(`${thisMonth}T00:00:00Z`));
  const breakdown = categoryBreakdown(
    spendingByCategory(data.transactions, view, thisMonth, endOfMonth(thisMonth)),
    (id) => (id ? (cats.get(id)?.name ?? 'Unknown') : 'Uncategorised'),
  );
  const segments = breakdown.slices.map((s, i) => ({
    key: s.key,
    label: s.label,
    cents: s.cents,
    colour: (s.key === 'other' ? 0 : i + 1) as ChartColour,
  }));
  const groupLines = buckets.summary.lines.filter((l) => l.group.kind === 'spending');

  return (
    <>
      <PageHeader title="Reports" />
      <div className="reports">
        <Segmented label="Report" value={tab} onChange={setTab} options={VIEWS} block />
        <p className="reports-caption">Actual posted transactions only.</p>

        {tab === 'trend' && (
          <Card
            title="Income vs spending"
            className="report-trend"
            action={
              <Segmented
                label="Months shown"
                value={span}
                onChange={setSpan}
                options={[
                  { value: '6', label: '6 mo' },
                  { value: '12', label: '12 mo' },
                ]}
                className="reports-span"
              />
            }
          >
            <IncomeSpendingBars
              label={`Income and spending by month, ${bars[0]!.longLabel} to ${bars[bars.length - 1]!.longLabel}`}
              months={bars}
            />
            <p className="reports-note">
              Transfers between your own accounts (including to savings and between personal and
              business) are excluded.
            </p>
          </Card>
        )}

        {tab === 'categories' && (
          <Card title={`Spending by category · ${thisMonthLabel}`} className="report-categories">
            {segments.length === 0 ? (
              <Empty title="No spending recorded this month" icon="reports" />
            ) : (
              <>
                <Donut
                  label={`Spending by category, ${thisMonthLabel}`}
                  centreLabel="spent"
                  showPercent
                  size={148}
                  totalCents={breakdown.totalCents}
                  segments={segments}
                />
                <ListGroup className="report-cat-list" label="Categories">
                  {segments.map((s) => {
                    const common = {
                      title: s.label,
                      leading: (
                        <span
                          className="dot"
                          style={
                            {
                              '--dot':
                                s.colour === 0 ? 'var(--chart-other)' : `var(--chart-${s.colour})`,
                            } as CSSProperties
                          }
                        />
                      ),
                      trailing: (
                        <span className="report-cat-value">
                          <span className="report-cat-pct">
                            {percentLabel(s.cents, breakdown.totalCents)}
                          </span>
                          <Money cents={s.cents} />
                        </span>
                      ),
                    };
                    if (s.key === 'other')
                      return <ListRow key={s.key} {...common} className="report-cat-static" />;
                    const param = s.key === 'uncategorised' ? '__none' : s.key;
                    return (
                      <ListRow
                        key={s.key}
                        {...common}
                        to={`/transactions?category=${encodeURIComponent(param)}`}
                        state={{ fromLabel: 'Reports' }}
                      />
                    );
                  })}
                </ListGroup>
              </>
            )}
          </Card>
        )}

        {tab === 'goals' && (
          <Card
            title="Groups vs goals"
            className="report-goals"
            action={
              <Link className="card-link" to="/categories" state={{ fromLabel: 'Reports' }}>
                Goals ›
              </Link>
            }
          >
            <p className="reports-note">
              This period: {formatDisplayDate(buckets.period.start)} –{' '}
              {formatDisplayDate(buckets.period.end)}
            </p>
            {buckets.summary.incomeCents === 0 && buckets.summary.expenseCents === 0 ? (
              <Empty title="Nothing recorded this period yet" icon="budgets" />
            ) : (
              <BudgetBars
                label="Spending per group against its goal"
                lines={groupLines.map((l) => ({
                  key: l.group.id,
                  label: `${l.group.name} (goal ${l.targetPercent}%)`,
                  limitCents: l.targetCents,
                  spentCents: l.actualCents,
                  // Saving more than the goal isn't "over": show it as reached.
                  remainingCents: isGoalToReach(l.group) ? Math.max(0, l.leftCents) : l.leftCents,
                }))}
              />
            )}
          </Card>
        )}
      </div>
    </>
  );
}
