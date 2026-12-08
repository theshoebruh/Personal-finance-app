import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSync } from './SyncContext';
import { useApp, useFinanceData } from './AppContext';
import { FocusModeContext } from './FocusMode';
import { SyncPill } from '@/features/settings/SyncCard';
import { TransactionForm, TransferForm } from '@/features/transactions/TransactionForms';
import { subscriptionRows } from '@/domain/calculations/subscriptions';
import { addDays } from '@/domain/dates';
import { Icon, type IconName } from '@/components/icons';
import { Sheet } from '@/components/Sheet';
import { Empty, useStatus } from '@/components/ui';
import { NAV_GROUPS, TAB_ADD_INDEX, TAB_ITEMS, activeTabFor } from './nav';

/** Values of the `?new=` URL param that open the transaction form sheet on any route. */
type NewKind = 'transaction' | 'transfer';
const NEW_PARAM: Record<string, NewKind> = { '1': 'transaction', transfer: 'transfer' };

const ADD_ACTIONS: {
  to: string;
  label: string;
  hint: string;
  icon: IconName;
  /** Opens the form sheet in place (keeps the href as a deep link). */
  newParam?: string;
}[] = [
  {
    to: '/import',
    label: 'Import bank statement',
    hint: 'A CSV file from your banking app or website',
    icon: 'import',
  },
  {
    to: '/transactions?new=1',
    label: 'Add a transaction',
    hint: 'Cash, a card payment or income',
    icon: 'plus',
    newParam: '1',
  },
  {
    to: '/transactions?new=transfer',
    label: 'Move money',
    hint: 'A transfer between your own accounts',
    icon: 'transfer',
    newParam: 'transfer',
  },
];

/** Bottom sheet opened by the tab bar's Add button. Its first option gets focus. */
function AddSheet({
  onClose,
  returnFocus,
}: {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  /** Add `?new=…` to the current page instead of leaving it (the form opens in a sheet). */
  const openHere = (e: MouseEvent<HTMLAnchorElement>, value: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const params = new URLSearchParams(location.search);
    params.set('new', value);
    navigate(
      { pathname: location.pathname, search: `?${params.toString()}` },
      { state: { newSheetPushed: true } },
    );
  };
  return (
    <Sheet title="Add" titleStyle="display" onClose={onClose} returnFocus={returnFocus}>
      <ul className="action-list">
        {ADD_ACTIONS.map((a) => (
          <li key={a.to}>
            <Link
              to={a.to}
              className="action-row"
              onClick={a.newParam ? (e) => openHere(e, a.newParam!) : undefined}
            >
              <span className="action-icon">
                <Icon name={a.icon} />
              </span>
              <span className="action-text">
                <strong>{a.label}</strong>
                <small>{a.hint}</small>
              </span>
              <Icon name="chevron-right" size={18} />
            </Link>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/**
 * The add-transaction / move-money form as a full-height sheet, shown on any route while the
 * URL has `?new=1` or `?new=transfer`. Closing it removes the param (going back if the Add
 * sheet pushed it, so the browser Back gesture also closes it).
 */
function NewTransactionSheet({
  kind,
  onClose,
  onDone,
}: {
  kind: NewKind;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const { today } = useApp();
  const data = useFinanceData();
  const [params] = useSearchParams();
  const title = kind === 'transfer' ? 'Move money' : 'Add transaction';
  if (!data) return null;
  const active = data.accounts.filter((a) => a.active);
  const needed = kind === 'transfer' ? 2 : 1;
  return (
    <Sheet
      title={title}
      size="full"
      onClose={onClose}
      // Amount first: it's what you came to type.
      initialFocus='input[inputmode="decimal"]'
    >
      {active.length < needed ? (
        <Empty
          title={kind === 'transfer' ? 'Add a second account first' : 'Add an account first'}
          icon="accounts"
          action={
            <Link className="btn" to="/accounts">
              Go to Accounts
            </Link>
          }
        >
          <p>
            {kind === 'transfer'
              ? 'Moving money needs two of your accounts.'
              : 'Transactions belong to an account.'}
          </p>
        </Empty>
      ) : kind === 'transfer' ? (
        <TransferForm accounts={data.accounts} today={today} onDone={onDone} onCancel={onClose} />
      ) : (
        <TransactionForm
          accounts={data.accounts}
          categories={data.categories}
          editing={null}
          defaultAccountId={params.get('account') || undefined}
          today={today}
          onDone={onDone}
          onCancel={onClose}
        />
      )}
    </Sheet>
  );
}

/** How many bills are due today or in the next 3 days (and not yet paid), for the Bills tab. */
function useBillsDueSoon(): number {
  const { db, today } = useApp();
  return (
    useLiveQuery(async () => {
      try {
        const rules = (await db.recurringRules.toArray()).filter(
          (r) => r.active && r.direction === 'expense',
        );
        if (rules.length === 0) return 0;
        const txns = await db.transactions.toArray();
        const window = { start: today, end: addDays(today, 3) };
        return subscriptionRows(rules, txns, window, today).filter((r) => r.state === 'due').length;
      } catch {
        // A badge is never worth an error screen (e.g. the database closing on sign-out).
        return 0;
      }
    }, [db, today]) ?? 0
  );
}

export function Layout() {
  const [addOpen, setAddOpen] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const [focusMode, setFocusMode] = useState(false);
  const sync = useSync();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { statusNode, setStatus } = useStatus();
  const billsDue = useBillsDueSoon();

  useEffect(() => {
    setAddOpen(false);
  }, [location.pathname, location.search]);
  // Each page starts at the top, like a native app (jsdom has no scrollTo).
  useEffect(() => {
    if (typeof window.scrollTo === 'function' && !navigator.userAgent.includes('jsdom')) {
      window.scrollTo(0, 0);
    }
  }, [location.pathname]);

  const newKind = NEW_PARAM[params.get('new') ?? ''];
  const pushedNew = (location.state as { newSheetPushed?: boolean } | null)?.newSheetPushed;
  const closeNew = useCallback(() => {
    if (pushedNew && location.key !== 'default') {
      navigate(-1);
      return;
    }
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('new');
        return next;
      },
      { replace: true },
    );
  }, [pushedNew, location.key, navigate, setParams]);
  const doneNew = (msg: string) => {
    closeNew();
    setStatus({ tone: 'success', text: msg });
  };

  const activeTab = activeTabFor(location.pathname);
  const tab = (n: (typeof TAB_ITEMS)[number]) => (
    <Link
      key={n.to}
      to={n.to}
      className="tab"
      aria-current={activeTab === n.to ? 'page' : undefined}
    >
      <span className="tab-icon">
        <Icon name={n.icon} />
        {n.to === '/subscriptions' && billsDue > 0 && (
          <span className="tab-badge" aria-hidden="true">
            {billsDue}
          </span>
        )}
      </span>
      {n.label}
      {n.to === '/subscriptions' && billsDue > 0 && (
        <span className="visually-hidden">{`, ${billsDue} due soon`}</span>
      )}
    </Link>
  );

  return (
    <FocusModeContext.Provider value={setFocusMode}>
      <div className="app-shell" data-flow={focusMode ? 'focus' : undefined}>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <nav className="sidebar" aria-label="Main">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true" />
            Finance Hub
          </div>
          {NAV_GROUPS.map((g) => (
            <div key={g.label ?? 'main'} className="sidebar-group">
              {g.label && <div className="sidebar-group-label">{g.label}</div>}
              {g.items.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.to === '/'}>
                  <Icon name={n.icon} size={20} />
                  {n.label}
                </NavLink>
              ))}
            </div>
          ))}
          <div className="sidebar-footer">
            {sync ? (
              <NavLink to="/settings" className="sync-pill-link">
                <SyncPill />
              </NavLink>
            ) : (
              'Data is stored on this device only. Back up regularly from Settings.'
            )}
          </div>
        </nav>

        <main id="main" className="main" tabIndex={-1}>
          <Outlet />
        </main>

        {addOpen && <AddSheet onClose={() => setAddOpen(false)} returnFocus={addButton} />}
        {newKind && (
          <NewTransactionSheet key={newKind} kind={newKind} onClose={closeNew} onDone={doneNew} />
        )}
        {statusNode}
        <nav className="tab-bar" aria-label="Main">
          {TAB_ITEMS.slice(0, TAB_ADD_INDEX).map(tab)}
          <button
            ref={addButton}
            type="button"
            className="tab tab-add"
            aria-haspopup="dialog"
            aria-expanded={addOpen}
            onClick={() => setAddOpen((o) => !o)}
          >
            <span className="tab-add-button">
              <Icon name="plus" size={26} />
            </span>
            Add
          </button>
          {TAB_ITEMS.slice(TAB_ADD_INDEX).map(tab)}
        </nav>
      </div>
    </FocusModeContext.Provider>
  );
}
