import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApp } from '@/app/AppContext';
import { type GroupLine, isGoalToReach } from '@/domain/calculations/buckets';
import type { GoalMode } from '@/domain/models';
import { formatZAR, formatZARWhole } from '@/domain/money';
import { currentBalance, singleAccountBalance } from '@/domain/calculations/balances';
import { AccountPicker, SavingsAccountView } from './AccountPicker';
import { BusinessAccountView } from './BusinessAccountView';
import { PeriodChip } from './PeriodChip';
import { loadDemoData } from '@/services/demoService';
import {
  Alert,
  Card,
  CountUpMoney,
  DateText,
  Money,
  Skeleton,
  SkeletonGroup,
  SkeletonList,
  useStatus,
} from '@/components/ui';
import { Icon } from '@/components/icons';
import { openGroup, shouldAnimateClick } from '@/app/viewTransition';
import { PageHeader } from '@/components/PageHeader';
import { ListGroup, ListRow } from '@/components/ListRow';
import { StickyActions } from '@/components/StickyActions';
import { Donut, Ring, fraction, type DonutSegment, type RingTone } from '@/components/charts';
import { UNCATEGORISED_COLOUR, groupColour, useBuckets } from './useBuckets';
import { SubscriptionsCard } from '../subscriptions/SubscriptionsCard';
import './home.css';

/**
 * Rings always use the group's own colour so the groups are easy to tell apart; whether a
 * group is over, nearly at or past its goal is said in words (see `LeftText`) and, when over, by
 * the card's red edge.
 */
export function ringTone(line: GroupLine): RingTone {
  return `chart-${groupColour(line.group)}`;
}

export function percentText(p: number | null): string {
  return p === null ? '–' : `${p.toLocaleString('en-ZA', { maximumFractionDigits: 1 })}%`;
}

/** The goal in words: "50%" of income, or "R4 000" in amount mode. */
export function goalText(line: GroupLine, mode: GoalMode): string {
  return mode === 'amount' ? formatZARWhole(line.targetCents) : `${line.targetPercent}%`;
}

/** The ring's centre: % of income, or (amount mode) how much of the goal is used. */
export function ringPercent(line: GroupLine, mode: GoalMode): number | null {
  if (mode === 'percent') return line.actualPercent;
  return line.targetCents > 0 ? Math.round((line.actualCents * 100) / line.targetCents) : null;
}

/** No goal to measure against (a Rand goal left at 0, or a 0% goal): the ring shows "No goal". */
export function hasNoGoal(line: GroupLine): boolean {
  return line.targetCents <= 0;
}

/** Over budget: a spending group past its goal, or less than nothing left over. */
export function isOver(line: GroupLine): boolean {
  if (line.group.kind === 'leftover') return line.actualCents < 0;
  return !isGoalToReach(line.group) && line.leftCents < 0;
}

/**
 * Status in words. Spending groups: "R152 left", "Almost at goal · R40 left" (85%+), "R796
 * over". Savings and Buffer count up: "R85 to go" or "Goal reached ✓"; a negative Buffer means
 * spending is more than income.
 */
export function LeftText({ line }: { line: GroupLine }) {
  if (isGoalToReach(line.group)) {
    if (line.group.kind === 'leftover' && line.actualCents < 0) {
      return (
        <span className="negative">
          Spent <Money cents={-line.actualCents} /> more than income
        </span>
      );
    }
    const toGo = line.targetCents - line.actualCents;
    return toGo <= 0 ? (
      <span className="positive">Goal reached ✓</span>
    ) : (
      <span>
        <Money cents={toGo} /> to go
      </span>
    );
  }
  if (line.leftCents < 0) {
    return (
      <span className="negative">
        <Money cents={-line.leftCents} /> over
      </span>
    );
  }
  const almost = line.targetCents > 0 && line.actualCents >= line.targetCents * 0.85;
  return almost ? (
    <span className="warning-text">
      Almost at goal · <Money cents={line.leftCents} /> left
    </span>
  ) : (
    <span>
      <Money cents={line.leftCents} /> left
    </span>
  );
}

/** A compact 2×2 tile: 56px ring, name, goal, amount of goal, status in words. */
function GroupCard({ line, mode }: { line: GroupLine; mode: GoalMode }) {
  const name = line.group.name;
  const over = isOver(line);
  const noGoal = hasNoGoal(line);
  const navigate = useNavigate();
  const to = `/group/${line.group.id}`;
  return (
    <Link
      to={to}
      className={`group-card home-tile group-tone-${groupColour(line.group)}`}
      data-over={over || undefined}
      onClick={(e) => {
        if (!shouldAnimateClick(e)) return;
        e.preventDefault();
        openGroup(navigate, to, e.currentTarget);
      }}
    >
      <span className="home-tile-top">
        <span className="home-ring" data-empty={noGoal || undefined}>
          <Ring
            value={
              noGoal ? 0 : fraction(Math.max(0, line.actualCents), Math.max(1, line.targetCents))
            }
            label={
              noGoal
                ? `${name}: ${formatZAR(line.actualCents)} spent, no goal set`
                : mode === 'amount'
                  ? `${name}: ${formatZAR(line.actualCents)} of ${formatZAR(line.targetCents)} goal, ${percentText(ringPercent(line, mode))} of goal`
                  : `${name}: ${formatZAR(line.actualCents)} of ${formatZAR(line.targetCents)} target, ${percentText(line.actualPercent)} of income (goal ${line.targetPercent}%)`
            }
            size={56}
            thickness={6}
            tone={ringTone(line)}
          >
            {noGoal ? (
              <span className="home-ring-empty">No goal</span>
            ) : (
              <span className="group-card-pct">{percentText(ringPercent(line, mode))}</span>
            )}
          </Ring>
        </span>
        <Icon name="chevron-right" size={16} />
      </span>
      <span className="home-tile-name">{name}</span>
      <span className="home-tile-goal">
        {noGoal ? 'no goal set' : <>goal {goalText(line, mode)}</>}
      </span>
      <span className="home-tile-amounts">
        {noGoal ? (
          <>
            <Money cents={line.actualCents} whole /> spent
          </>
        ) : (
          <>
            <Money cents={line.actualCents} whole /> / <Money cents={line.targetCents} whole />
          </>
        )}
      </span>
      <span className="home-tile-left">
        <LeftText line={line} />
      </span>
    </Link>
  );
}

const DEMO_DISMISS_KEY = 'homeDemoNoteHidden';
const CHECKLIST_DISMISS_KEY = 'homeChecklistHidden';

function readFlag(storage: () => Storage, key: string): boolean {
  try {
    return storage().getItem(key) === '1';
  } catch {
    return false;
  }
}
function writeFlag(storage: () => Storage, key: string) {
  try {
    storage().setItem(key, '1');
  } catch {
    // Storage unavailable: hidden until the page is reloaded.
  }
}

/** The three getting-started steps; each ticks itself off from the data. */
function Checklist({
  hasAccount,
  hasTransactions,
  allCategorised,
  onDismiss,
}: {
  hasAccount: boolean;
  hasTransactions: boolean;
  allCategorised: boolean;
  onDismiss?: () => void;
}) {
  const step = (done: boolean, n: number) => (
    <span className="home-step" data-done={done || undefined} aria-hidden="true">
      {done ? <Icon name="check" size={16} /> : n}
    </span>
  );
  const state = (done: boolean) => (done ? 'Done' : undefined);
  return (
    <ListGroup
      header="Get started"
      className="home-section"
      footer={
        onDismiss && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onDismiss}>
            Hide these steps
          </button>
        )
      }
    >
      <ListRow
        to="/accounts"
        state={{ fromLabel: 'Home' }}
        leading={step(hasAccount, 1)}
        title="Add your bank account"
        subtitle={state(hasAccount) ?? 'With its balance'}
      />
      <ListRow
        to="/import"
        state={{ fromLabel: 'Home' }}
        leading={step(hasTransactions, 2)}
        title="Import a statement"
        subtitle={state(hasTransactions) ?? 'CSV from your banking app'}
      />
      <ListRow
        to="/categories"
        state={{ fromLabel: 'Home' }}
        leading={step(hasTransactions && allCategorised, 3)}
        title="Check the categories"
        subtitle={
          state(hasTransactions && allCategorised) ??
          'Fix any it got wrong; it learns for next time'
        }
      />
    </ListGroup>
  );
}

function HomeSkeleton() {
  return (
    <SkeletonGroup label="Loading your data…" className="home-skeleton">
      <Skeleton shape="title" width="40%" />
      <Skeleton shape="hero" />
      <SkeletonList rows={4} />
    </SkeletonGroup>
  );
}

export function HomePage() {
  const { store, today } = useApp();
  const buckets = useBuckets();
  const { run, statusNode } = useStatus();
  const [demoHidden, setDemoHidden] = useState(() =>
    readFlag(() => sessionStorage, DEMO_DISMISS_KEY),
  );
  const [checklistHidden, setChecklistHidden] = useState(() =>
    readFlag(() => localStorage, CHECKLIST_DISMISS_KEY),
  );
  if (!buckets) return <HomeSkeleton />;
  const { data, account, setAccountId, period, summary, dayNumber, totalDays } = buckets;
  const balance = account
    ? singleAccountBalance(account, data.transactions)
    : currentBalance(data.accounts, data.transactions);
  const sinceWhen = period.mode === 'pay_period' ? 'Since payday' : 'This month';

  if (data.accounts.length === 0) {
    return (
      <>
        <PageHeader title="Welcome" />
        <div className="home-welcome">
          <h2 className="home-welcome-title">Your money, sorted into groups</h2>
          <p className="hero-sub">
            Import your bank statement and every transaction is sorted into Needs, Wants and
            Savings, or groups of your own. You see what you spent, what’s left, and how close you
            are to your goals.
          </p>
        </div>
        <Checklist hasAccount={false} hasTransactions={false} allCategorised={false} />
        {statusNode}
        <StickyActions>
          <Link className="btn btn-primary" to="/accounts" state={{ fromLabel: 'Home' }}>
            Add account
          </Link>
          <button
            type="button"
            className="btn"
            onClick={() =>
              void run(
                () => loadDemoData(store, today),
                'Demo data loaded — clear it any time in Settings',
              )
            }
          >
            Explore with demo data
          </button>
        </StickyActions>
      </>
    );
  }

  const spendLines = summary.lines.filter((l) => l.group.kind === 'spending');
  const leftover = summary.lines.find((l) => l.group.kind === 'leftover');
  const segments: DonutSegment[] = [
    ...spendLines
      .filter((l) => l.actualCents > 0)
      .map((l) => ({
        key: l.group.id,
        label: l.group.name,
        cents: l.actualCents,
        colour: groupColour(l.group),
      })),
    ...(summary.uncategorisedCents > 0
      ? [
          {
            key: 'uncategorised',
            label: 'No category yet',
            cents: summary.uncategorisedCents,
            colour: UNCATEGORISED_COLOUR,
          },
        ]
      : []),
  ];
  const hasDemo = data.accounts.some((a) => a.isDemo);
  const showChecklist = !checklistHidden && data.transactions.length === 0;

  return (
    <>
      <PageHeader
        title="Home"
        accessory={
          <div className="chip-row home-chips">
            <AccountPicker
              accounts={data.accounts}
              transactions={data.transactions}
              value={account?.id ?? ''}
              onChange={setAccountId}
            />
            <PeriodChip period={period} dayNumber={dayNumber} totalDays={totalDays} />
          </div>
        }
      />
      {hasDemo && !demoHidden && (
        <div className="home-demo">
          <Icon name="info" size={18} />
          <p>
            Demo data ·{' '}
            <Link to="/settings?section=data" state={{ fromLabel: 'Home' }}>
              Clear in Settings
            </Link>
          </p>
          <button
            type="button"
            className="icon-btn icon-btn-ghost"
            aria-label="Hide the demo data note"
            onClick={() => {
              writeFlag(() => sessionStorage, DEMO_DISMISS_KEY);
              setDemoHidden(true);
            }}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      {period.awaitingSalarySince && (
        <Alert tone="info">
          Payday was due on <DateText date={period.awaitingSalarySince} />, but your salary isn’t in
          yet, so this period continues until it arrives. Import your statement once it’s in and the
          new period starts on that day.
        </Alert>
      )}

      {account && account.workspace === 'business' ? (
        <BusinessAccountView account={account} balance={balance} buckets={buckets} />
      ) : account && !account.includeInSpendable ? (
        <SavingsAccountView account={account} balance={balance} buckets={buckets} />
      ) : (
        <>
          <Card className="hero home-hero">
            <p className="hero-label">
              {account ? (
                <>
                  Balance <span className="hero-label-note"> · {account.name}</span>
                </>
              ) : (
                <>
                  Current balance
                  {balance.accountCount > 1 && (
                    <span className="hero-label-note">
                      {' '}
                      · {balance.accountCount} spendable accounts
                    </span>
                  )}
                </>
              )}
            </p>
            <p className="hero-amount">
              <CountUpMoney cents={balance.afterPendingCents} countKey="home-balance" split />
            </p>
            {balance.pendingCents !== 0 && (
              <p className="hero-sub">
                Includes <Money cents={Math.abs(balance.pendingCents)} /> still pending (your bank’s
                balance before it clears: <Money cents={balance.postedCents} />)
              </p>
            )}
            <div className="totals-row">
              <div>
                <span className="totals-label">Income</span>
                <CountUpMoney
                  cents={summary.incomeCents}
                  countKey="home-income"
                  className="positive"
                />
              </div>
              <div>
                <span className="totals-label">Spent</span>
                <CountUpMoney cents={summary.expenseCents} countKey="home-spent" />
              </div>
              <div>
                <span className="totals-label">Left this period</span>
                <CountUpMoney cents={summary.leftCents} countKey="home-left" tone />
              </div>
            </div>
            <p className="period-explainer hero-sub">
              {summary.leftCents < 0 ? (
                <>
                  {sinceWhen}, <Money cents={-summary.leftCents} /> more went out than came in. That
                  comes out of money you already had, not an overdraft.
                </>
              ) : (
                <>
                  {sinceWhen}, you’ve spent <Money cents={summary.leftCents} /> less than came in.
                </>
              )}
              {summary.pendingOutCents > 0 && (
                <>
                  {' '}
                  Spent includes <Money cents={summary.pendingOutCents} /> still pending.
                </>
              )}
            </p>
          </Card>

          {showChecklist && (
            <Checklist
              hasAccount
              hasTransactions={false}
              allCategorised={false}
              onDismiss={() => {
                writeFlag(() => localStorage, CHECKLIST_DISMISS_KEY);
                setChecklistHidden(true);
              }}
            />
          )}

          {summary.uncategorisedCents > 0 && (
            <div className="alert alert-warning home-alert">
              <span className="alert-icon" aria-hidden="true">
                !
              </span>
              <p>
                <Money cents={summary.uncategorisedCents} /> of spending has no category yet.
              </p>
              <Link
                className="btn btn-sm"
                to="/transactions?category=__none"
                state={{ fromLabel: 'Home' }}
              >
                Sort them
              </Link>
            </div>
          )}
          {summary.goalMode === 'amount' && summary.targetTotalCents === 0 && (
            <Alert tone="info">
              Your goals are set as Rand amounts but none has an amount yet.{' '}
              <Link to="/categories" state={{ fromLabel: 'Home' }}>
                Set them
              </Link>
              .
            </Alert>
          )}
          {summary.goalMode === 'percent' && summary.targetTotalPercent !== 100 && (
            <Alert tone="info">
              Your group goals add up to {summary.targetTotalPercent}%, not 100%.{' '}
              <Link to="/categories" state={{ fromLabel: 'Home' }}>
                Adjust them
              </Link>
              .
            </Alert>
          )}

          <div className="home-section-head">
            <h2 className="section-title">Groups</h2>
            <Link className="card-link" to="/categories" state={{ fromLabel: 'Home' }}>
              Edit groups
            </Link>
          </div>
          <div className="group-grid home-groups">
            {spendLines.map((l) => (
              <GroupCard key={l.group.id} line={l} mode={summary.goalMode} />
            ))}
            {leftover && <GroupCard line={leftover} mode={summary.goalMode} />}
          </div>

          {segments.length > 0 && (
            <details className="card home-disclosure">
              <summary>
                See spending by group
                <span className="home-disclosure-chevron" aria-hidden="true" />
              </summary>
              <Donut
                segments={segments}
                totalCents={summary.expenseCents}
                label="Spending by group this period"
                centreLabel="spent"
                showPercent
              />
            </details>
          )}

          <SubscriptionsCard
            data={data}
            period={period}
            today={today}
            accountId={account?.id ?? null}
          />

          {summary.incomeByCategory.length > 0 && (
            <ListGroup header="Income" className="home-section">
              {summary.incomeByCategory.map((c) => (
                <ListRow
                  key={c.categoryId || 'none'}
                  title={c.name}
                  trailing={<Money cents={c.cents} />}
                />
              ))}
            </ListGroup>
          )}
        </>
      )}
      {statusNode}
    </>
  );
}
