import type { FinanceData } from '@/app/AppContext';
import {
  billsForAccount,
  subscriptionRows,
  subscriptionTotals,
} from '@/domain/calculations/subscriptions';
import type { IsoDate } from '@/domain/dates';
import { ListGroup, ListRow } from '@/components/ListRow';
import { Badge, Money } from '@/components/ui';
import './subscriptions.css';

/** Home: how many of this period's bills are paid, and what's still to come (one row → Bills). */
export function SubscriptionsCard({
  data,
  period,
  today,
  accountId = null,
}: {
  data: FinanceData;
  period: { start: IsoDate; end: IsoDate };
  today: IsoDate;
  /** Only this account's bills (all accounts when null). */
  accountId?: string | null;
}) {
  const rows = billsForAccount(
    subscriptionRows(data.recurringRules, data.transactions, period, today),
    accountId,
  ).filter((r) => r.state !== 'paused' && r.state !== 'not_due');
  if (rows.length === 0) return null;
  const paid = rows.filter(
    (r) => r.state === 'paid' || r.state === 'pending' || r.state === 'marked_paid',
  ).length;
  const late = rows.filter((r) => r.state === 'late').length;
  const { toComeCents } = subscriptionTotals(rows);
  return (
    <ListGroup label="Bills" className="sub-home">
      <ListRow
        to="/subscriptions"
        icon="bills"
        title="Bills & subscriptions"
        subtitle={
          <>
            {paid} of {rows.length} paid
            {toComeCents > 0 && (
              <>
                {' '}
                · <Money cents={toComeCents} /> to come
              </>
            )}
          </>
        }
        trailing={
          late > 0 ? (
            <Badge kind="late">{late} not seen</Badge>
          ) : paid === rows.length ? (
            <Badge kind="paid">All paid</Badge>
          ) : undefined
        }
      />
    </ListGroup>
  );
}
