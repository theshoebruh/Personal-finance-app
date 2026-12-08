import Dexie from 'dexie';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app/App';
import { FinanceDb } from '@/data/local-db/db';
import { createDexieStore } from '@/data/repositories/dexieStore';
import type { FinanceStore } from '@/data/repositories/types';
import { addDays, todayInAppZone } from '@/domain/dates';
import { createAccount } from '@/services/accountsService';
import { ensureInitialised, updateSettings } from '@/services/settingsService';
import { createTransaction } from '@/services/transactionsService';

let n = 0;
let db: FinanceDb;
let store: FinanceStore;
let rfId: string;

beforeEach(async () => {
  localStorage.clear();
  db = new FinanceDb(`business-ui-${++n}`);
  store = createDexieStore(db);
  await ensureInitialised(store);
  await updateSettings(store, { budgetPeriodMode: 'calendar_month' });
  const start = `${todayInAppZone().slice(0, 8)}01`;
  const account = (name: string, workspace: 'personal' | 'business') =>
    createAccount(store, {
      name,
      type: 'current',
      workspace,
      openingBalanceCents: 0,
      openingBalanceDate: addDays(start, -1),
      includeInSpendable: true,
    });
  const main = await account('Main', 'personal');
  rfId = (await account('Redline Faith', 'business')).id;
  await createTransaction(store, {
    accountId: main.id,
    date: start,
    description: 'Salary',
    amountCents: 1_200_000,
    type: 'income',
    categoryId: 'cat-salary',
  });
});
afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

/** Opens the account chip's sheet and picks an account. */
async function showAccount(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: /^Show account/ }));
  const list = screen.getByRole('radiogroup', { name: 'Show account' });
  await user.click(within(list).getByRole('radio', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Show account' })).toBeNull());
}

it('sets up Redline Faith and shows its spending by its own categories', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/" />);
  await showAccount(user, 'Redline Faith');

  // The setup row opens a sheet that lists the categories and sets them up.
  await user.click(
    await screen.findByRole('button', { name: /^Set up Redline Faith Add its own categories/ }),
  );
  const sheet = screen.getByRole('dialog', { name: 'Set up Redline Faith' });
  expect(within(sheet).getByText('Editing software')).toBeInTheDocument();
  await user.click(within(sheet).getByRole('button', { name: 'Set up Redline Faith' }));
  expect(await screen.findByText('Redline Faith categories added')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Set up Redline Faith/ })).not.toBeInTheDocument();

  // A purchase from the business account, in a business category.
  const start = `${todayInAppZone().slice(0, 8)}01`;
  await createTransaction(store, {
    accountId: rfId,
    date: start,
    description: 'Print shop',
    amountCents: 40_000,
    type: 'expense',
    categoryId: 'cat-biz-prints',
  });
  const line = await screen.findByRole('link', { name: /Prints/ });
  expect(line).toHaveTextContent('400,00');
  expect(line).toHaveAttribute('href', `/transactions?account=${rfId}&category=cat-biz-prints`);
  expect(screen.queryByText('Groups')).not.toBeInTheDocument();

  // All: the personal budget has a Redline Faith group, and the print job isn't in it.
  await showAccount(user, 'All spendable accounts');
  const rfGroup = await screen.findByRole('link', { name: /Redline Faith/ });
  expect(rfGroup).toHaveTextContent(/R\s0,00/);
  await waitFor(() => expect(screen.queryByText(/has no category yet/)).not.toBeInTheDocument());
});

it('lists the business categories on the Categories page', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/categories" />);
  const card = (await screen.findByText('Redline Faith (business account)')).closest('section')!;
  await user.click(within(card).getByRole('button', { name: /Set up Redline Faith/ }));
  expect(
    await within(card).findByRole('button', { name: 'Rename Editing software' }),
  ).toBeInTheDocument();
  await user.type(within(card).getByLabelText('New Redline Faith category'), 'Packaging');
  await user.click(within(card).getByRole('button', { name: 'Add' }));
  expect(await within(card).findByRole('button', { name: 'Rename Packaging' })).toBeInTheDocument();
});
