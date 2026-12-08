import { useState, type FormEvent } from 'react';
import { useApp, useFinanceData } from '@/app/AppContext';
import {
  TRANSACTION_STATUSES,
  TRANSACTION_STATUS_LABELS,
  TRANSACTION_TYPE_LABELS,
  type Account,
  type Category,
  type Transaction,
  type TransactionStatus,
} from '@/domain/models';
import { centsToDecimalString, parseAmountToCents } from '@/domain/money';
import {
  type SimpleTransactionType,
  createTransaction,
  createTransfer,
  transferKindFor,
  updateTransaction,
  updateTransfer,
  convertToTransfer,
} from '@/services/transactionsService';
import { Alert, Field } from '@/components/ui';
import { Icon } from '@/components/icons';
import { Segmented } from '@/components/Segmented';
import { CategoryPicker } from '@/features/categories/CategoryPicker';
import { useHomeAccount } from '@/features/home/homeAccount';
import { AccountOptions } from '../shared';
import { TRANSFER_KIND_LABELS } from '@/domain/models';
import { defaultAccountFor, isPersonalSpendable } from './txnFormat';
import './transactions.css';

const SIMPLE_TYPES: SimpleTransactionType[] = ['expense', 'income', 'refund', 'adjustment'];

/** Move focus to the first field (in this order) that has an error. */
function focusFirstError(errs: Record<string, string>, order: [key: string, id: string][]) {
  const first = order.find(([key]) => errs[key]);
  if (first) document.getElementById(first[1])?.focus();
}

/** The big amount field every form starts with ("R" prefix, decimal keypad). */
function AmountField({
  id,
  value,
  onChange,
  error,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
}) {
  return (
    <Field label="Amount (R)" htmlFor={id} error={error}>
      <div className="txn-amount">
        <span className="txn-amount-prefix" aria-hidden="true">
          R
        </span>
        <input
          id={id}
          className="txn-amount-input"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          placeholder="0.00"
        />
      </div>
    </Field>
  );
}

/** Save (primary) and Cancel, stuck to the bottom of the sheet while the form scrolls. */
function FormActions({ submit, onCancel }: { submit: string; onCancel: () => void }) {
  return (
    <div className="txn-form-actions">
      <button type="button" className="btn" onClick={onCancel}>
        Cancel
      </button>
      <button type="submit" className="btn btn-primary">
        {submit}
      </button>
    </div>
  );
}

export function TransactionForm({
  accounts,
  categories,
  editing,
  defaultAccountId,
  today,
  onDone,
  onCancel,
}: {
  accounts: Account[];
  categories: Category[];
  editing: Transaction | null;
  defaultAccountId?: string | undefined;
  today: string;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const { store } = useApp();
  const data = useFinanceData();
  const [homeAccountId] = useHomeAccount();
  const [accountId, setAccountId] = useState(
    editing?.accountId ?? defaultAccountId ?? defaultAccountFor(accounts, homeAccountId),
  );
  const [type, setType] = useState<SimpleTransactionType>(
    (editing?.type as SimpleTransactionType | undefined) ?? 'expense',
  );
  const [direction, setDirection] = useState<'in' | 'out'>(
    editing && editing.amountCents < 0 ? 'out' : 'in',
  );
  const [amount, setAmount] = useState(
    editing ? centsToDecimalString(Math.abs(editing.amountCents)) : '',
  );
  const [date, setDate] = useState(editing?.date ?? today);
  const [description, setDescription] = useState(editing?.description ?? '');
  const [categoryId, setCategoryId] = useState(editing?.categoryId ?? '');
  const [status, setStatus] = useState<TransactionStatus>(editing?.status ?? 'posted');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const account = accounts.find((a) => a.id === accountId);
  const categoryKind = type === 'income' ? 'income' : type === 'adjustment' ? undefined : 'expense';
  const category = categories.find((c) => c.id === categoryId);
  const otherType = type === 'refund' || type === 'adjustment';
  // Open "More details" up front when editing something that uses them (set once, so it
  // doesn't snap shut while you're changing the type inside it).
  const [detailsOpen] = useState(
    () =>
      !!editing &&
      (editing.type === 'refund' ||
        editing.type === 'adjustment' ||
        editing.status !== 'posted' ||
        !!editing.notes?.trim()),
  );

  const changeType = (t: SimpleTransactionType) => {
    if (t === type) return;
    setType(t);
    setCategoryId('');
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const cents = parseAmountToCents(amount);
    if (!accountId) errs.account = 'Choose an account';
    if (cents === null || cents <= 0)
      errs.amount = 'Enter an amount greater than zero, e.g. 149.99';
    if (!date) errs.date = 'Choose a date';
    if (!description.trim()) errs.description = 'Add a short description';
    setErrors(errs);
    focusFirstError(errs, [
      ['amount', 'tx-amount'],
      ['description', 'tx-desc'],
      ['account', 'tx-account'],
      ['date', 'tx-date'],
    ]);
    if (Object.keys(errs).length > 0 || cents === null) return;
    const input = {
      accountId,
      date,
      description: description.trim(),
      amountCents: cents,
      type,
      adjustmentDirection: direction,
      categoryId: type === 'adjustment' ? null : categoryId || null,
      status,
      notes: notes.trim(),
    };
    try {
      if (editing) {
        await updateTransaction(store, editing.id, input);
        onDone('Transaction updated');
      } else {
        await createTransaction(store, { ...input, notes: input.notes || undefined });
        onDone('Transaction added');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <form
      className="form txn-form"
      onSubmit={submit}
      noValidate
      aria-label={editing ? 'Edit transaction' : 'Add transaction'}
    >
      {editing && editing.source !== 'manual' && (
        <Alert tone="info">
          Imported from {editing.source.toUpperCase()}. The original description is kept:{' '}
          <q>{editing.originalDescription ?? editing.description}</q>
        </Alert>
      )}
      {submitError && <Alert tone="negative">{submitError}</Alert>}

      <AmountField id="tx-amount" value={amount} onChange={setAmount} error={errors.amount} />

      <div className="txn-kind">
        <Segmented<SimpleTransactionType>
          label="Money out or in"
          block
          value={type}
          onChange={changeType}
          options={[
            { value: 'expense', label: 'Spent' },
            { value: 'income', label: 'Received' },
          ]}
        />
        {otherType && (
          <p className="hint txn-kind-note">
            {TRANSACTION_TYPE_LABELS[type]}
            {type === 'adjustment' &&
              (direction === 'in' ? ' · increases the balance' : ' · decreases the balance')}
            . Change it under More details.
          </p>
        )}
      </div>

      <Field label="Description" htmlFor="tx-desc" error={errors.description}>
        <input
          id="tx-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          aria-invalid={!!errors.description}
          autoComplete="off"
          enterKeyHint="next"
          placeholder="e.g. Checkers groceries"
        />
      </Field>

      {type !== 'adjustment' && (
        <Field
          label="Category"
          htmlFor="tx-cat"
          hint={account ? `Showing ${account.workspace} categories` : undefined}
        >
          <button
            id="tx-cat"
            type="button"
            className="txn-picker-button"
            aria-haspopup="dialog"
            aria-label={`Category: ${category?.name ?? 'Uncategorised'}`}
            onClick={() => setPicking(true)}
          >
            <span className={category ? '' : 'muted'}>{category?.name ?? 'Uncategorised'}</span>
            <Icon name="chevron-down" size={18} />
          </button>
        </Field>
      )}

      <div className="txn-form-pair">
        <Field label="Account" htmlFor="tx-account" error={errors.account}>
          <select id="tx-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Choose…</option>
            <AccountOptions accounts={accounts} includeArchived={!!editing} />
          </select>
        </Field>
        <Field label="Date" htmlFor="tx-date" error={errors.date}>
          <input id="tx-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>

      <details className="txn-more" open={detailsOpen}>
        <summary>More details</summary>
        <div className="txn-more-body">
          <Field label="Type" htmlFor="tx-type">
            <select
              id="tx-type"
              value={type}
              onChange={(e) => changeType(e.target.value as SimpleTransactionType)}
            >
              {SIMPLE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {TRANSACTION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </Field>
          {type === 'adjustment' && (
            <Field label="Direction" htmlFor="tx-dir">
              <select
                id="tx-dir"
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'in' | 'out')}
              >
                <option value="in">Increase balance</option>
                <option value="out">Decrease balance</option>
              </select>
            </Field>
          )}
          <Field
            label="Status"
            htmlFor="tx-status"
            hint="Pending items are not in the posted balance."
          >
            <select
              id="tx-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as TransactionStatus)}
            >
              {TRANSACTION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {TRANSACTION_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes (optional)" htmlFor="tx-notes">
            <textarea
              id="tx-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </div>
      </details>

      <FormActions submit={editing ? 'Save changes' : 'Add transaction'} onCancel={onCancel} />

      {picking && (
        <CategoryPicker
          title="Category"
          categories={categories}
          groups={data?.budgetGroups ?? []}
          kind={categoryKind}
          workspace={account?.workspace}
          value={categoryId || null}
          noneLabel="Uncategorised"
          onSelect={(id) => setCategoryId(id ?? '')}
          onClose={() => setPicking(false)}
        />
      )}
    </form>
  );
}

export function TransferForm({
  accounts,
  editingTransferId,
  initial,
  today,
  onDone,
  onCancel,
}: {
  accounts: Account[];
  /** When editing, only date/amount/notes/status can change (both legs together). */
  editingTransferId?: string | undefined;
  initial?: {
    fromAccountId: string;
    toAccountId: string;
    amountCents: number;
    date: string;
    notes?: string | undefined;
  };
  today: string;
  onDone: (msg: string) => void;
  onCancel: () => void;
}) {
  const { store } = useApp();
  const [homeAccountId] = useHomeAccount();
  const active = accounts.filter((a) => a.active);
  // New transfers start from the everyday account, to savings (a non-spendable account) if any.
  const [fromId, setFromId] = useState(
    () => initial?.fromAccountId ?? defaultAccountFor(accounts, homeAccountId),
  );
  const [toId, setToId] = useState(() => {
    if (initial) return initial.toAccountId;
    const from = defaultAccountFor(accounts, homeAccountId);
    const others = active.filter((a) => a.id !== from);
    const personal = others.filter((a) => a.workspace === 'personal');
    return (personal.find((a) => !isPersonalSpendable(a)) ?? personal[0] ?? others[0])?.id ?? '';
  });
  const [amount, setAmount] = useState(initial ? centsToDecimalString(initial.amountCents) : '');
  const [date, setDate] = useState(initial?.date ?? today);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const from = accounts.find((a) => a.id === fromId);
  const to = accounts.find((a) => a.id === toId);
  const editing = !!editingTransferId;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const cents = parseAmountToCents(amount);
    if (!fromId) errs.from = 'Choose an account';
    if (!toId) errs.to = 'Choose an account';
    if (fromId && fromId === toId) errs.to = 'Choose a different account';
    if (cents === null || cents <= 0) errs.amount = 'Enter an amount greater than zero';
    setErrors(errs);
    focusFirstError(errs, [
      ['amount', 'tr-amount'],
      ['from', 'tr-from'],
      ['to', 'tr-to'],
    ]);
    if (Object.keys(errs).length > 0 || cents === null) return;
    try {
      if (editingTransferId) {
        await updateTransfer(store, editingTransferId, {
          amountCents: cents,
          date,
          notes: notes.trim(),
        });
        onDone('Transfer updated');
      } else {
        await createTransfer(store, {
          fromAccountId: fromId,
          toAccountId: toId,
          amountCents: cents,
          date,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        });
        onDone('Transfer recorded');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <form
      className="form txn-form"
      onSubmit={submit}
      noValidate
      aria-label={editing ? 'Edit transfer' : 'Add transfer'}
    >
      {submitError && <Alert tone="negative">{submitError}</Alert>}

      <AmountField id="tr-amount" value={amount} onChange={setAmount} error={errors.amount} />

      <div className="txn-transfer-accounts">
        <Field label="From" htmlFor="tr-from" error={errors.from}>
          <select
            id="tr-from"
            value={fromId}
            disabled={editing}
            onChange={(e) => setFromId(e.target.value)}
          >
            <option value="">Choose…</option>
            <AccountOptions accounts={accounts} includeArchived={editing} />
          </select>
        </Field>
        {!editing && (
          <button
            type="button"
            className="icon-btn txn-swap"
            aria-label="Swap accounts"
            onClick={() => {
              setFromId(toId);
              setToId(fromId);
            }}
          >
            <Icon name="swap" size={18} />
          </button>
        )}
        <Field label="To" htmlFor="tr-to" error={errors.to}>
          <select
            id="tr-to"
            value={toId}
            disabled={editing}
            onChange={(e) => setToId(e.target.value)}
          >
            <option value="">Choose…</option>
            <AccountOptions accounts={accounts} includeArchived={editing} />
          </select>
        </Field>
      </div>
      {from && to && from.id !== to.id ? (
        <p className="hint txn-transfer-kind">
          Recorded as <strong>{TRANSFER_KIND_LABELS[transferKindFor(from, to)]}</strong>
          {from.workspace !== to.workspace
            ? ', shown separately in business reports and left out of combined income and spending.'
            : ': not income or spending, so moving money to savings is saving, not an expense.'}
        </p>
      ) : (
        <p className="hint txn-transfer-kind">
          Transfers move money between accounts you own. They never count as income or spending.
        </p>
      )}

      <Field label="Date" htmlFor="tr-date">
        <input id="tr-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Notes (optional)" htmlFor="tr-notes">
        <input id="tr-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      <FormActions submit={editing ? 'Save transfer' : 'Record transfer'} onCancel={onCancel} />
    </form>
  );
}

/**
 * Turns an existing income/expense into a transfer between your own accounts (e.g. a statement
 * row "TRANSFER TO SAVINGS" that was imported as spending). Links to the matching entry in the
 * other account when there is one.
 */
export function ConvertToTransferPanel({
  txn,
  accounts,
  onDone,
}: {
  txn: Transaction;
  accounts: Account[];
  onDone: (msg: string) => void;
}) {
  const { store } = useApp();
  const others = accounts.filter((a) => a.active && a.id !== txn.accountId);
  const [otherId, setOtherId] = useState('');
  const [recordOtherSide, setRecordOtherSide] = useState(true);
  const [error, setError] = useState<string | null>(null);
  if (others.length === 0 || txn.type === 'adjustment') return null;
  const outgoing = txn.amountCents < 0;

  async function convert() {
    setError(null);
    try {
      const outcome = await convertToTransfer(store, txn.id, otherId, { recordOtherSide });
      const name = others.find((a) => a.id === otherId)?.name ?? 'the other account';
      onDone(
        outcome === 'paired' || outcome === 'joined'
          ? `Converted to a transfer and linked to the matching entry in ${name}`
          : outcome === 'both_sides'
            ? `Converted to a transfer; the other side was recorded in ${name}`
            : 'Converted to a transfer',
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section className="form txn-form" aria-label="Convert to transfer">
      <h3 className="txn-convert-q">Is this a transfer between your own accounts?</h3>
      <p className="hint">
        Transfers aren’t income or spending. If the other account already has the matching amount
        within 3 days, the two are linked; otherwise this becomes one side of a transfer.
      </p>
      {error && <Alert tone="negative">{error}</Alert>}
      <Field label={outgoing ? 'Transfer to' : 'Transfer from'} htmlFor="conv-account">
        <select id="conv-account" value={otherId} onChange={(e) => setOtherId(e.target.value)}>
          <option value="">Choose…</option>
          <AccountOptions accounts={others} />
        </select>
      </Field>
      <label className="check txn-check">
        <input
          type="checkbox"
          checked={recordOtherSide}
          onChange={(e) => setRecordOtherSide(e.target.checked)}
        />
        If there’s no matching entry, record the other side in that account too
      </label>
      <div className="txn-form-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!otherId}
          onClick={() => void convert()}
        >
          Convert to transfer
        </button>
      </div>
    </section>
  );
}
