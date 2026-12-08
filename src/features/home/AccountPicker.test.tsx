import Dexie from 'dexie';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app/App';
import { FinanceDb } from '@/data/local-db/db';
import { createDexieStore } from '@/data/repositories/dexieStore';
import type { FinanceStore } from '@/data/repositories/types';
import { makeAccount, makeTransfer, makeTxn } from '@/test/factories';
import { singleAccountBalance, transactionsForAccount } from '@/domain/calculations/balances';
import { addDays, todayInAppZone } from '@/domain/dates';
import { createAccount } from '@/services/accountsService';
import { ensureInitialised, updateSettings } from '@/services/settingsService';
import { createTransaction, createTransfer } from '@/services/transactionsService';

describe('one account’s transactions', () => {
  it('include the other side of its transfers, and nothing else', () => {
    const main = makeAccount({ id: 'main' });
    const saver = makeAccount({ id: 'saver', includeInSpendable: false });
    const other = makeAccount({ id: 'other' });
    const [out, into] = makeTransfer(main, saver, 10_000);
    const own = makeTxn({ accountId: 'main', amountCents: -500 });
    const elsewhere = makeTxn({ accountId: 'other', amountCents: -700 });
    expect(transactionsForAccount([out, into, own, elsewhere], 'main')).toEqual([out, into, own]);
    expect(
      singleAccountBalance({ ...other, openingBalanceCents: 1_000 }, [elsewhere]),
    ).toMatchObject({
      afterPendingCents: 300,
      accountCount: 1,
    });
  });
});

let n = 0;
let db: FinanceDb;
let store: FinanceStore;

beforeEach(async () => {
  localStorage.clear();
  db = new FinanceDb(`account-picker-${++n}`);
  store = createDexieStore(db);
  await ensureInitialised(store);
  await updateSettings(store, { budgetPeriodMode: 'calendar_month' });
  const today = todayInAppZone();
  const start = `${today.slice(0, 8)}01`;
  const opened = addDays(start, -1);
  const account = (name: string, type: 'current' | 'savings', spendable: boolean) =>
    createAccount(store, {
      name,
      type,
      workspace: 'personal',
      openingBalanceCents: 0,
      openingBalanceDate: opened,
      includeInSpendable: spendable,
    });
  const main = await account('Main', 'current', true);
  const rf = await account('Redline Faith', 'current', true);
  const saver = await account('7 Day Saver', 'savings', false);
  const add = (
    accountId: string,
    description: string,
    cents: number,
    type: 'income' | 'expense',
    categoryId: string,
  ) =>
    createTransaction(store, {
      accountId,
      date: start,
      description,
      amountCents: cents,
      type,
      categoryId,
    });
  await add(main.id, 'Salary', 1_200_000, 'income', 'cat-salary');
  await add(main.id, 'Groceries', 100_000, 'expense', 'cat-groceries');
  await add(rf.id, 'Printing', 30_000, 'expense', 'cat-snacks');
  await createTransfer(store, {
    fromAccountId: main.id,
    toAccountId: saver.id,
    date: start,
    amountCents: 240_000,
  });
});
afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

/** Opens the account chip's sheet and picks an account (the sheet closes on a tap). */
async function showAccount(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: /^Show account/ }));
  const list = screen.getByRole('radiogroup', { name: 'Show account' });
  await user.click(within(list).getByRole('radio', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Show account' })).toBeNull());
}

const hero = async () => (await screen.findByText('Left this period')).closest('section')!;
/** The amount shown under a label in the totals row, e.g. figure('Spent'). */
const figure = async (label: string) =>
  within(await hero()).getByText(label, { selector: '.totals-label' }).parentElement!;

it('switches Home between all accounts and one, and remembers the choice', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/" />);
  // All: R12 000 in; R1 000 + R300 spent + R2 400 saved.
  expect(within(await hero()).getByText(/2 spendable accounts/)).toBeInTheDocument();
  await waitFor(async () => expect(await figure('Spent')).toHaveTextContent('3 700,00'));

  await showAccount(user, 'Redline Faith');
  expect(screen.getByRole('button', { name: 'Show account: Redline Faith' })).toBeInTheDocument();
  expect(within(await hero()).getByText(/Redline Faith/)).toBeInTheDocument();
  await waitFor(async () => expect(await figure('Spent')).toHaveTextContent('300,00'));
  expect(await figure('Income')).toHaveTextContent(/R\s0,00$/);
  expect(localStorage.getItem('homeAccount')).toBeTruthy();

  // Main: its transfer into savings still counts as saving.
  await showAccount(user, 'Main');
  await waitFor(async () => expect(await figure('Spent')).toHaveTextContent('3 400,00'));

  // A group page follows the choice.
  await user.click(screen.getByRole('link', { name: /^Savings/ }));
  expect(await screen.findByText(/Main only/)).toBeInTheDocument();
});

it('shows a savings account’s balance and what moved in, not groups', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/" />);
  await showAccount(user, '7 Day Saver');
  const card = (await screen.findByText('Moved in')).closest('section')!;
  expect(within(card).getAllByText(/2 400,00/).length).toBeGreaterThan(0);
  expect(screen.queryByText('Groups')).not.toBeInTheDocument();
  // Its recent moves fill the page, with a link to all its transactions.
  const moves = screen.getByRole('region', { name: 'Recent moves' });
  expect(within(moves).getAllByText(/from Main/).length).toBeGreaterThan(0);
  expect(within(moves).getByRole('link', { name: 'See its transactions' })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/transactions\?account=/),
  );
});
