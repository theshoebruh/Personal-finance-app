import Dexie from 'dexie';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app/App';
import { FinanceDb } from '@/data/local-db/db';
import { createDexieStore } from '@/data/repositories/dexieStore';
import type { FinanceStore } from '@/data/repositories/types';
import { todayInAppZone } from '@/domain/dates';
import { createAccount } from '@/services/accountsService';
import { ensureInitialised } from '@/services/settingsService';
import { createTransaction, createTransfer } from '@/services/transactionsService';

let n = 0;
let db: FinanceDb;
let store: FinanceStore;

beforeEach(async () => {
  db = new FinanceDb(`activity-ui-${++n}`);
  store = createDexieStore(db);
  await ensureInitialised(store);
  const today = todayInAppZone();
  const acc = await createAccount(store, {
    name: 'Main',
    type: 'current',
    workspace: 'personal',
    openingBalanceCents: 0,
    openingBalanceDate: today,
    includeInSpendable: true,
  });
  const add = (description: string, type: 'income' | 'expense') =>
    createTransaction(store, {
      accountId: acc.id,
      date: today,
      description,
      amountCents: 18_000,
      type,
      categoryId: null,
      status: 'needs_review',
    });
  await add('Print shop', 'expense');
  await add('Payment from a friend', 'income');
});
afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

/** The radio options (category names) in the open category picker sheet. */
const pickerOptions = (title: string) =>
  within(screen.getByRole('radiogroup', { name: title }))
    .getAllByRole('radio')
    .map((r) => r.textContent?.replace('✓', '').trim());

it('offers only categories that fit the selected transactions', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/transactions" />);
  await user.click(await screen.findByRole('button', { name: 'Select' }));
  await user.click(await screen.findByRole('checkbox', { name: /Print shop/ }));
  await user.click(screen.getByRole('button', { name: 'Category for selected' }));
  let options = pickerOptions('Category for selected');
  // Personal spending: personal categories, not the business-only ones, and no income.
  expect(options).toContain('Software & storage');
  expect(options).not.toContain('Stock & materials');
  expect(options).not.toContain('Side income');
  await user.keyboard('{Escape}');

  await user.click(screen.getByRole('checkbox', { name: /Print shop/ }));
  await user.click(screen.getByRole('checkbox', { name: /Payment from a friend/ }));
  await user.click(screen.getByRole('button', { name: 'Category for selected' }));
  options = pickerOptions('Category for selected');
  // Income categories only, including "Transfer from savings".
  expect(options).toContain('Transfer from savings');
  expect(options).toContain('Side income');
  expect(options).not.toContain('Groceries');

  await user.click(screen.getByRole('radio', { name: 'Side income' }));
  expect(await screen.findByText('Updated 1 transaction')).toBeInTheDocument();
  expect((await store.transactions.list()).find((t) => t.type === 'income')?.categoryId).toBe(
    'cat-side-income',
  );
});

it('explains the real reason when a mixed selection can’t take a category', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/transactions" />);
  await user.click(await screen.findByRole('button', { name: 'Select' }));
  await user.click(await screen.findByRole('checkbox', { name: /Print shop/ }));
  await user.click(screen.getByRole('checkbox', { name: /Payment from a friend/ }));
  const panel = screen.getByRole('region', { name: 'Bulk actions' });
  expect(within(panel).getByText(/selected income and spending together/)).toBeInTheDocument();
  await user.click(within(panel).getByRole('button', { name: 'Category for selected' }));
  // Only "Uncategorised" is left to choose.
  expect(pickerOptions('Category for selected')).toEqual(['Uncategorised']);
});

it('edits from the row menu in a sheet, and tapping a row opens the same sheet', async () => {
  const today = todayInAppZone();
  const [main] = await store.accounts.list();
  const savings = await createAccount(store, {
    name: 'Emergency Savings',
    type: 'savings',
    workspace: 'personal',
    openingBalanceCents: 0,
    openingBalanceDate: today,
    includeInSpendable: false,
  });
  await createTransfer(store, {
    fromAccountId: main!.id,
    toAccountId: savings.id,
    date: today,
    amountCents: 240_000,
  });
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/transactions" />);
  const [more] = await screen.findAllByRole('button', {
    name: 'More actions for Transfer from Main',
  });
  await user.click(more!);
  await user.click(screen.getByRole('button', { name: 'Edit Transfer from Main' }));
  const sheet = await screen.findByRole('dialog', { name: 'Edit transfer' });
  expect(within(sheet).getByRole('form', { name: 'Edit transfer' })).toBeInTheDocument();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  // Tap the row itself.
  await user.click(screen.getByRole('button', { name: /^Print shop/ }));
  const edit = await screen.findByRole('dialog', { name: 'Edit transaction' });
  const form = within(edit).getByRole('form', { name: 'Edit transaction' });
  const desc = within(form).getByLabelText('Description');
  await user.clear(desc);
  await user.type(desc, 'Print shop (posters)');
  await user.click(within(form).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await screen.findByText('Print shop (posters)')).toBeInTheDocument();
});

it('archives and deletes from the row menu (delete is confirmed)', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/transactions" />);
  await user.click(await screen.findByRole('button', { name: 'More actions for Print shop' }));
  await user.click(screen.getByRole('button', { name: 'Archive Print shop' }));
  await waitFor(() => expect(screen.queryByText('Print shop')).toBeNull());
  expect(
    (await store.transactions.list()).find((t) => t.description === 'Print shop')?.archived,
  ).toBe(true);

  await user.click(screen.getByRole('button', { name: 'More actions for Payment from a friend' }));
  await user.click(screen.getByRole('button', { name: 'Delete Payment from a friend' }));
  const dialog = await screen.findByRole('alertdialog');
  await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await waitFor(async () =>
    expect((await store.transactions.list()).map((t) => t.description)).toEqual(['Print shop']),
  );
});

it('changes one transaction’s category from the row menu', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/transactions" />);
  await user.click(await screen.findByRole('button', { name: 'More actions for Print shop' }));
  await user.click(screen.getByRole('button', { name: 'Change category for Print shop' }));
  await user.click(await screen.findByRole('radio', { name: 'Software & storage' }));
  expect(await screen.findByText('Updated 1 transaction')).toBeInTheDocument();
});

it('shows URL filters as chips and writes filter changes back to the URL', async () => {
  const user = userEvent.setup({ delay: null });
  render(
    <App db={db} store={store} initialPath="/transactions?category=__none&status=needs_review" />,
  );
  const chips = await screen.findByRole('group', { name: 'Active filters' });
  expect(within(chips).getByRole('button', { name: 'Remove filter: Uncategorised' })).toBeVisible();
  expect(within(chips).getByRole('button', { name: 'Remove filter: Needs review' })).toBeVisible();
  expect(screen.getByText('2 transactions')).toBeInTheDocument();

  // Filters sheet: choosing a type adds a chip (and narrows the list).
  await user.click(screen.getByRole('button', { name: /^Filters/ }));
  const sheet = await screen.findByRole('dialog', { name: 'Filters' });
  await user.selectOptions(within(sheet).getByLabelText('Type'), 'income');
  await user.click(within(sheet).getByRole('button', { name: 'Show 1 result' }));
  expect(await screen.findByRole('button', { name: 'Remove filter: Income' })).toBeVisible();
  expect(screen.queryByText('Print shop')).toBeNull();

  // Removing a chip clears that filter; Clear all clears the rest.
  await user.click(screen.getByRole('button', { name: 'Remove filter: Income' }));
  expect(await screen.findByText('Print shop')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Clear all' }));
  expect(screen.queryByRole('group', { name: 'Active filters' })).toBeNull();
});

it('shows an empty state with a way to clear filters when nothing matches', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/transactions" />);
  await user.type(await screen.findByRole('searchbox', { name: 'Search' }), 'nothing like this');
  expect(screen.getByText('No transactions match')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(await screen.findByText('Print shop')).toBeInTheDocument();
});
