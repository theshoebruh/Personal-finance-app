import { Link, useNavigate } from 'react-router';
import { useState, type FormEvent } from 'react';
import { useApp, useFinanceData } from '@/app/AppContext';
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABELS,
  WORKSPACE_LABELS,
  type Account,
  type AccountType,
  type Workspace,
} from '@/domain/models';
import { accountBalance, pendingTotal, reconciliationStatus } from '@/domain/calculations/balances';
import { centsToDecimalString, parseAmountToCents } from '@/domain/money';
import {
  createAccount,
  defaultIncludeInSpendable,
  deleteAccount,
  setAccountActive,
  updateAccount,
} from '@/services/accountsService';
import {
  Alert,
  Badge,
  Card,
  DateText,
  Empty,
  Field,
  Loading,
  Money,
  useStatus,
} from '@/components/ui';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { ListGroup, ListRow } from '@/components/ListRow';
import { PageHeader } from '@/components/PageHeader';
import { Sheet } from '@/components/Sheet';
import { StickyActions } from '@/components/StickyActions';
import './accounts.css';

interface FormState {
  name: string;
  type: AccountType;
  workspace: Workspace;
  institution: string;
  openingBalance: string;
  openingBalanceDate: string;
  includeInSpendable: boolean;
  reconciledBalance: string;
  reconciledDate: string;
}

function emptyForm(today: string): FormState {
  return {
    name: '',
    type: 'current',
    workspace: 'personal',
    institution: '',
    openingBalance: '',
    openingBalanceDate: today,
    includeInSpendable: true,
    reconciledBalance: '',
    reconciledDate: '',
  };
}

function formFromAccount(a: Account): FormState {
  return {
    name: a.name,
    type: a.type,
    workspace: a.workspace,
    institution: a.institution ?? '',
    openingBalance: centsToDecimalString(a.openingBalanceCents),
    openingBalanceDate: a.openingBalanceDate,
    includeInSpendable: a.includeInSpendable,
    reconciledBalance:
      a.reconciledBalanceCents === undefined ? '' : centsToDecimalString(a.reconciledBalanceCents),
    reconciledDate: a.reconciledDate ?? '',
  };
}

function AccountForm({
  initial,
  editing,
  hasTransactions,
  onCancel,
  onSaved,
}: {
  initial: FormState;
  editing: Account | null;
  hasTransactions: boolean;
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const { store } = useApp();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!form.name.trim()) errs.name = 'Enter an account name';
    const opening = form.openingBalance.trim() === '' ? 0 : parseAmountToCents(form.openingBalance);
    if (opening === null)
      errs.openingBalance = 'Enter an amount like 1234.56 (use - for overdrawn)';
    if (!form.openingBalanceDate) errs.openingBalanceDate = 'Choose a date';
    let reconciled: number | undefined;
    if (form.reconciledBalance.trim() !== '') {
      const r = parseAmountToCents(form.reconciledBalance);
      if (r === null) errs.reconciledBalance = 'Enter a valid amount';
      else reconciled = r;
      if (!form.reconciledDate) errs.reconciledDate = 'Choose the statement date';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0 || opening === null) return;
    try {
      const common = {
        name: form.name.trim(),
        type: form.type,
        workspace: form.workspace,
        institution: form.institution.trim() || undefined,
        openingBalanceCents: opening,
        openingBalanceDate: form.openingBalanceDate,
        includeInSpendable: form.includeInSpendable,
      };
      if (editing) {
        await updateAccount(store, editing.id, {
          ...common,
          reconciledBalanceCents: reconciled,
          reconciledDate: reconciled === undefined ? undefined : form.reconciledDate,
        });
        onSaved('Account updated');
      } else {
        await createAccount(store, common);
        onSaved('Account added');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <form
      className="form account-form"
      onSubmit={submit}
      noValidate
      aria-label={editing ? 'Edit account' : 'Add account'}
    >
      {submitError && <Alert tone="negative">{submitError}</Alert>}
      <div className="form-row">
        <Field label="Account name" htmlFor="acc-name" error={errors.name}>
          <input
            id="acc-name"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            aria-invalid={!!errors.name}
            autoComplete="off"
            placeholder="e.g. Capitec main"
          />
        </Field>
        <Field label="Institution (optional)" htmlFor="acc-inst">
          <input
            id="acc-inst"
            value={form.institution}
            onChange={(e) => set('institution', e.target.value)}
            autoComplete="off"
            placeholder="e.g. Capitec"
          />
        </Field>
      </div>
      <div className="form-row">
        <Field label="Type" htmlFor="acc-type">
          <select
            id="acc-type"
            value={form.type}
            onChange={(e) => {
              const type = e.target.value as AccountType;
              setForm((f) => ({ ...f, type, includeInSpendable: defaultIncludeInSpendable(type) }));
            }}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Workspace"
          htmlFor="acc-ws"
          hint={
            editing && hasTransactions ? 'Locked because this account has transactions.' : undefined
          }
        >
          <select
            id="acc-ws"
            value={form.workspace}
            disabled={!!editing && hasTransactions}
            onChange={(e) => set('workspace', e.target.value as Workspace)}
          >
            <option value="personal">{WORKSPACE_LABELS.personal}</option>
            <option value="business">{WORKSPACE_LABELS.business}</option>
          </select>
        </Field>
      </div>
      <div className="form-row">
        <Field
          label="Opening balance (R)"
          htmlFor="acc-open"
          error={errors.openingBalance}
          hint="The balance at the start of the opening date. Transactions before this date are treated as already included."
        >
          <input
            id="acc-open"
            inputMode="decimal"
            value={form.openingBalance}
            onChange={(e) => set('openingBalance', e.target.value)}
            aria-invalid={!!errors.openingBalance}
            placeholder="0.00"
          />
        </Field>
        <Field
          label="Opening balance date"
          htmlFor="acc-open-date"
          error={errors.openingBalanceDate}
        >
          <input
            id="acc-open-date"
            type="date"
            value={form.openingBalanceDate}
            onChange={(e) => set('openingBalanceDate', e.target.value)}
          />
        </Field>
      </div>
      <label className="check account-spendable">
        <input
          type="checkbox"
          checked={form.includeInSpendable}
          onChange={(e) => set('includeInSpendable', e.target.checked)}
        />
        <span>
          Count this balance as money available for day-to-day spending
          <span className="faint small"> — turn off for savings you don't want to spend.</span>
        </span>
      </label>
      {editing && (
        <fieldset className="account-reconcile">
          <legend>Reconciliation (optional)</legend>
          <p className="small muted">
            Enter a closing balance from a bank statement to check that your records agree with the
            bank.
          </p>
          <div className="form-row">
            <Field label="Statement balance (R)" htmlFor="acc-rec" error={errors.reconciledBalance}>
              <input
                id="acc-rec"
                inputMode="decimal"
                value={form.reconciledBalance}
                onChange={(e) => set('reconciledBalance', e.target.value)}
              />
            </Field>
            <Field label="Statement date" htmlFor="acc-rec-date" error={errors.reconciledDate}>
              <input
                id="acc-rec-date"
                type="date"
                value={form.reconciledDate}
                onChange={(e) => set('reconciledDate', e.target.value)}
              />
            </Field>
          </div>
        </fieldset>
      )}
      <div className="account-form-actions">
        <button type="submit" className="btn btn-primary btn-lg">
          {editing ? 'Save changes' : 'Add account'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function AccountDetails({
  account,
  balance,
  pending,
  count,
  rec,
}: {
  account: Account;
  balance: number;
  pending: number;
  count: number;
  rec: ReturnType<typeof reconciliationStatus>;
}) {
  return (
    <div className="account-details">
      <p className="account-details-balance">
        <Money cents={balance} />
      </p>
      <p className="account-details-tags">
        <Badge kind="neutral">{ACCOUNT_TYPE_LABELS[account.type]}</Badge>
        <Badge kind="neutral">{WORKSPACE_LABELS[account.workspace]}</Badge>
        {account.includeInSpendable ? (
          <Badge kind="positive">Spendable</Badge>
        ) : (
          <Badge kind="neutral">Not spendable</Badge>
        )}
        {!account.active && <Badge kind="due">Archived</Badge>}
        {account.isDemo && <Badge kind="neutral">Demo</Badge>}
      </p>
      <p className="small muted">
        {count} transaction{count === 1 ? '' : 's'}
        {account.institution ? ` · ${account.institution}` : ''}
      </p>
      {pending !== 0 && (
        <p className="small muted">
          Pending <Money cents={pending} />
        </p>
      )}
      {rec &&
        (rec.discrepancyCents === 0 ? (
          <p className="small muted">
            Reconciled to <DateText date={rec.reconciledDate} />
          </p>
        ) : (
          <p className="small warning-text">
            Differs from statement (<DateText date={rec.reconciledDate} />) by{' '}
            <Money cents={rec.discrepancyCents} signed />
          </p>
        ))}
    </div>
  );
}

export function AccountsPage() {
  const { store, today } = useApp();
  const data = useFinanceData();
  const navigate = useNavigate();
  const { run, statusNode, setStatus } = useStatus();
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [menuFor, setMenuFor] = useState<Account | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  if (!data) return <Loading />;
  const { accounts, transactions } = data;
  const visible = accounts
    .filter((a) => showArchived || a.active)
    .sort((a, b) => a.workspace.localeCompare(b.workspace) || a.name.localeCompare(b.name));
  const txnCount = (id: string) => transactions.filter((t) => t.accountId === id).length;
  const open = accounts.filter((a) => a.active);
  const spendable = open
    .filter((a) => a.includeInSpendable)
    .reduce((sum, a) => sum + accountBalance(a, transactions), 0);
  const savings = open
    .filter((a) => !a.includeInSpendable)
    .reduce((sum, a) => sum + accountBalance(a, transactions), 0);
  const archivedCount = accounts.length - open.length;

  const menuActions = (a: Account): SheetAction[] => {
    const count = txnCount(a.id);
    const actions: SheetAction[] = [
      {
        label: 'See transactions',
        icon: 'activity',
        onSelect: () =>
          void navigate(`/transactions?account=${encodeURIComponent(a.id)}`, {
            state: { fromLabel: 'Accounts' },
          }),
      },
      {
        label: 'Edit',
        ariaLabel: `Edit ${a.name}`,
        icon: 'edit',
        hint: 'Name, type, opening balance, reconciliation',
        onSelect: () => setEditing(a),
      },
      {
        label: a.active ? 'Archive' : 'Restore',
        ariaLabel: `${a.active ? 'Archive' : 'Restore'} ${a.name}`,
        icon: 'archive',
        hint: a.active ? 'Hide it; its transactions are kept' : undefined,
        onSelect: () =>
          void run(
            () => setAccountActive(store, a.id, !a.active),
            a.active ? 'Account archived' : 'Account restored',
          ),
      },
    ];
    if (count === 0) {
      actions.push({
        label: 'Delete',
        ariaLabel: `Delete ${a.name}`,
        icon: 'trash',
        tone: 'danger',
        confirm: {
          title: `Delete ${a.name}?`,
          message: 'The account has no transactions. This cannot be undone.',
          confirmLabel: 'Delete account',
        },
        onSelect: () => void run(() => deleteAccount(store, a.id), 'Account deleted'),
      });
    }
    return actions;
  };

  return (
    <>
      <PageHeader title="Accounts" />

      {accounts.length === 0 ? (
        <Card>
          <Empty title="No accounts yet" icon="accounts">
            <p>Add your Capitec current account, any savings accounts and your business account.</p>
          </Empty>
        </Card>
      ) : (
        <>
          <section className="card accounts-totals" aria-label="Account totals">
            <div>
              <span className="accounts-totals-label">Spendable</span>
              <Money cents={spendable} className="accounts-totals-value" />
            </div>
            <div>
              <span className="accounts-totals-label">Savings &amp; other</span>
              <Money cents={savings} className="accounts-totals-value" />
            </div>
          </section>

          <div className="list-stack">
            <ListGroup header="Your accounts">
              {visible.map((a) => {
                const balance = accountBalance(a, transactions);
                const rec = reconciliationStatus(a, transactions);
                const differs = rec !== null && rec.discrepancyCents !== 0;
                return (
                  <ListRow
                    key={a.id}
                    className="account-row"
                    hasPopup="dialog"
                    onClick={() => setMenuFor(a)}
                    title={a.name}
                    subtitle={
                      <>
                        {ACCOUNT_TYPE_LABELS[a.type]} · {WORKSPACE_LABELS[a.workspace]}
                        {!a.includeInSpendable && ' · Not spendable'}
                        {!a.active && (
                          <>
                            {' '}
                            <Badge kind="due">Archived</Badge>
                          </>
                        )}
                        {differs && (
                          <>
                            {' '}
                            <Badge kind="late">Check balance</Badge>
                          </>
                        )}
                      </>
                    }
                    trailing={<Money cents={balance} className="account-balance" />}
                  />
                );
              })}
              {visible.length === 0 && (
                <li className="list-group-item">
                  <p className="accounts-none small muted">All your accounts are archived.</p>
                </li>
              )}
            </ListGroup>

            <ListGroup label="Display options">
              <li className="list-group-item">
                <label className="list-row accounts-switch-row">
                  <span className="list-row-main">
                    <span className="list-row-title">Show archived</span>
                    <span className="list-row-sub">
                      {archivedCount === 0
                        ? 'No archived accounts'
                        : `${archivedCount} archived account${archivedCount === 1 ? '' : 's'}`}
                    </span>
                  </span>
                  <span className="list-row-trail">
                    <input
                      type="checkbox"
                      role="switch"
                      className="accounts-switch"
                      checked={showArchived}
                      onChange={(e) => setShowArchived(e.target.checked)}
                    />
                  </span>
                </label>
              </li>
            </ListGroup>
          </div>
        </>
      )}

      <details className="explainer accounts-explainer">
        <summary>How balances are calculated</summary>
        <p className="small muted">
          Balances are <strong>calculated</strong> from the opening balance plus transactions
          recorded in this app. No bank connection is used — add transactions manually or{' '}
          <Link to="/import" state={{ fromLabel: 'Accounts' }}>
            import a CSV statement
          </Link>
          . Check them against your bank with the reconciliation fields (Edit an account).
        </p>
      </details>

      <StickyActions>
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          Add account
        </button>
      </StickyActions>

      {menuFor && (
        <ActionSheet
          title={menuFor.name}
          onClose={() => setMenuFor(null)}
          description={
            <AccountDetails
              account={menuFor}
              balance={accountBalance(menuFor, transactions)}
              pending={pendingTotal(menuFor, transactions)}
              count={txnCount(menuFor.id)}
              rec={reconciliationStatus(menuFor, transactions)}
            />
          }
          actions={menuActions(menuFor)}
        />
      )}

      {editing && (
        <Sheet
          title={editing === 'new' ? 'Add account' : `Edit ${editing.name}`}
          size="full"
          onClose={() => setEditing(null)}
        >
          <AccountForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? emptyForm(today) : formFromAccount(editing)}
            editing={editing === 'new' ? null : editing}
            hasTransactions={editing !== 'new' && txnCount(editing.id) > 0}
            onCancel={() => setEditing(null)}
            onSaved={(msg) => {
              setEditing(null);
              setStatus({ tone: 'success', text: msg });
            }}
          />
        </Sheet>
      )}
      {statusNode}
    </>
  );
}
