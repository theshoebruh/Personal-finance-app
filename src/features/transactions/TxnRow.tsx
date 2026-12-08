import type { ReactNode } from 'react';
import {
  TRANSACTION_SOURCE_LABELS,
  TRANSACTION_STATUS_LABELS,
  TRANSFER_KIND_LABELS,
  type Transaction,
} from '@/domain/models';
import { Badge, DateText } from '@/components/ui';
import { Icon } from '@/components/icons';
import { signedAmount } from './txnFormat';

/**
 * One compact transaction row (about 60px): description, a meta line (date, account, category,
 * up to two status pills) and the signed amount in the text colour (money in is green with a +).
 *
 * - Normal mode: the row is a button (`onOpen`, e.g. edit in a sheet) plus a trailing "⋯"
 *   button named "More actions for {description}" (`onMore`).
 * - Select mode (`selecting`): a leading checkbox named "Select {description}"; tapping anywhere
 *   on the row toggles it. Rows that can't be selected (transfers) are shown dimmed.
 */
export function TxnRow({
  txn: t,
  accountName,
  categoryName,
  showDate = true,
  selecting = false,
  selectable = true,
  selected = false,
  onToggle,
  onOpen,
  onMore,
}: {
  txn: Transaction;
  accountName: string;
  /** The category's name; omit when uncategorised. */
  categoryName?: string | undefined;
  /** Show the date in the meta line (off when rows sit under a day header). */
  showDate?: boolean;
  selecting?: boolean;
  selectable?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  onOpen?: () => void;
  onMore?: () => void;
}) {
  const isTransfer = t.type === 'transfer';
  const meta: ReactNode[] = [];
  if (showDate) meta.push(<DateText key="date" date={t.date} />);
  meta.push(<span key="acc">{accountName}</span>);
  if (isTransfer)
    meta.push(<span key="kind">{TRANSFER_KIND_LABELS[t.transferKind ?? 'internal']}</span>);
  else if (categoryName) meta.push(<span key="cat">{categoryName}</span>);
  if (t.source !== 'manual')
    meta.push(<span key="src">{TRANSACTION_SOURCE_LABELS[t.source]}</span>);

  // At most two pills, most important first.
  const pills: ReactNode[] = [];
  if (t.status === 'needs_review')
    pills.push(
      <Badge key="st" kind="due">
        {TRANSACTION_STATUS_LABELS[t.status]}
      </Badge>,
    );
  else if (t.status === 'pending')
    pills.push(
      <Badge key="st" kind="pending">
        {TRANSACTION_STATUS_LABELS[t.status]}
      </Badge>,
    );
  else if (t.status === 'excluded')
    pills.push(
      <Badge key="st" kind="neutral">
        {TRANSACTION_STATUS_LABELS[t.status]}
      </Badge>,
    );
  if (t.archived)
    pills.push(
      <Badge key="arch" kind="neutral">
        Archived
      </Badge>,
    );
  if (!isTransfer && !categoryName && t.type !== 'adjustment')
    pills.push(
      <Badge key="unc" kind="warning">
        Uncategorised
      </Badge>,
    );
  if (t.type === 'refund')
    pills.push(
      <Badge key="ref" kind="neutral">
        Refund
      </Badge>,
    );
  if (t.type === 'adjustment')
    pills.push(
      <Badge key="adj" kind="neutral">
        Adjustment
      </Badge>,
    );
  // No per-row "Demo" pill: demo data is flagged on Home and in Settings, and a pill on every
  // row crowded out the account and category.

  const body = (
    <>
      <span className="txn-row-text">
        <span className="txn-row-title">
          {isTransfer && <Icon name="swap" size={14} />}
          <span className="txn-row-title-text">{t.description}</span>
        </span>
        <span className="txn-row-meta">
          <span className="txn-row-meta-text">
            {meta.flatMap((m, i) => (i === 0 ? [m] : [' · ', m]))}
          </span>
          {pills.slice(0, 2)}
        </span>
      </span>
      <span className={`txn-row-amount num${t.amountCents > 0 ? ' positive' : ''}`}>
        {signedAmount(t.amountCents)}
      </span>
    </>
  );

  if (selecting) {
    return (
      <li className="txn-row" data-selecting="true" data-disabled={!selectable || undefined}>
        {selectable ? (
          <label className="txn-row-main">
            <input
              type="checkbox"
              className="txn-row-check"
              aria-label={`Select ${t.description}`}
              checked={selected}
              onChange={onToggle}
            />
            {body}
          </label>
        ) : (
          <div className="txn-row-main">
            <span className="txn-row-check-placeholder" aria-hidden="true" />
            {body}
          </div>
        )}
      </li>
    );
  }

  return (
    <li className="txn-row">
      <button type="button" className="txn-row-main" onClick={onOpen} aria-haspopup="dialog">
        {body}
      </button>
      <button
        type="button"
        className="icon-btn icon-btn-ghost txn-row-more"
        aria-label={`More actions for ${t.description}`}
        aria-haspopup="dialog"
        onClick={onMore}
      >
        <Icon name="dots" size={20} />
      </button>
    </li>
  );
}
