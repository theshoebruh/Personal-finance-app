import Dexie from 'dexie';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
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
const today = todayInAppZone();
// Calendar months keep the period predictable: the 1st to the end of the month.
const start = `${today.slice(0, 8)}01`;

beforeEach(async () => {
  db = new FinanceDb(`subs-ui-${++n}`);
  store = createDexieStore(db);
  await ensureInitialised(store);
  await updateSettings(store, { budgetPeriodMode: 'calendar_month' });
  const acc = await createAccount(store, {
    name: 'Main',
    type: 'current',
    workspace: 'personal',
    openingBalanceCents: 0,
    openingBalanceDate: addDays(start, -40),
    includeInSpendable: true,
  });
  const charge = (description: string, cents: number, date: string) =>
    createTransaction(store, {
      accountId: acc.id,
      date,
      description,
      amountCents: cents,
      type: 'expense',
      categoryId: 'cat-subscriptions',
    });
  await charge('Recurring Card Purchase: Openai Chatgpt (Card 1111)', 38_000, start);
  await charge('Recurring Card Purchase: Openai Chatgpt (Card 1111)', 38_000, addDays(start, -31));
});
afterEach(async () => {
  // Unmount and let pending live queries settle before closing the DB.
  cleanup();
  await new Promise((r) => setTimeout(r, 100));
  db.close();
  await Dexie.delete(db.name);
});

it('adds subscriptions found in transactions and shows whether they’re paid', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/subscriptions" />);

  const found = (await screen.findByText('Found in your transactions')).closest('section')!;
  expect(within(found).getByText('Openai Chatgpt')).toBeInTheDocument();
  await user.click(within(found).getByRole('button', { name: 'Add Openai Chatgpt' }));
  expect(await screen.findByText('Openai Chatgpt added')).toBeInTheDocument();

  // Paid this period, counted as a Want (Subscriptions is in Wants).
  const list = screen.getByText('Your list').closest('section')!;
  const row = (await within(list).findByText('Openai Chatgpt')).closest('li')!;
  expect(within(row).getByText(/^Paid/)).toBeInTheDocument();
  expect(within(row).getByText('Wants')).toBeInTheDocument();
  expect(screen.queryByText('Found in your transactions')).not.toBeInTheDocument();
  const rules = await store.recurringRules.list();
  expect(rules).toHaveLength(1);
  expect(rules[0]).toMatchObject({
    frequency: 'monthly',
    amountCents: 38_000,
    categoryId: 'cat-subscriptions',
  });
});

it('adds a bill by hand, marks it paid and undoes that', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/subscriptions" />);
  const list = (await screen.findByText('Your list')).closest('section')!;
  await user.click(screen.getByRole('button', { name: 'Add a bill' }));
  const form = await screen.findByRole('form', { name: 'Add a subscription' });
  await user.type(within(form).getByLabelText('Name'), 'Rent');
  await user.type(within(form).getByLabelText('Amount (R)'), '4500');
  const due = within(form).getByLabelText('Date it goes off');
  await user.clear(due);
  await user.type(due, addDays(start, 1));
  // The category opens the shared picker sheet.
  await user.click(within(form).getByRole('button', { name: /^Category/ }));
  await user.click(await screen.findByRole('radio', { name: 'Rent / housing' }));
  expect(within(form).getByRole('button', { name: 'Category: Rent / housing' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Add to list' }));
  expect(await screen.findByText('Rent added')).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Add a subscription' })).not.toBeInTheDocument();

  const row = (await within(list).findByText('Rent')).closest('li')!;
  expect(within(row).getByText(/Not seen yet|^Due/)).toBeInTheDocument();
  expect(within(row).getByText('Needs')).toBeInTheDocument();
  await user.click(within(row).getByRole('button', { name: 'Mark paid' }));
  expect(await within(row).findByText('Marked paid')).toBeInTheDocument();
  expect(within(row).queryByRole('button', { name: 'Mark paid' })).not.toBeInTheDocument();

  // Undo paid, Edit, Pause and Delete live in the row's action sheet.
  await user.click(within(row).getByRole('button', { name: /^Rent/ }));
  await user.click(await screen.findByRole('button', { name: 'Undo paid' }));
  await waitFor(() => expect(within(row).queryByText('Marked paid')).not.toBeInTheDocument());
});

it('edits, pauses and deletes a bill from its action sheet', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/subscriptions" />);
  await user.click(await screen.findByRole('button', { name: 'Add Openai Chatgpt' }));
  await screen.findByText('Openai Chatgpt added');
  const list = screen.getByText('Your list').closest('section')!;
  const open = async () =>
    user.click(await within(list).findByRole('button', { name: /^Openai Chatgpt/ }));

  await open();
  await user.click(await screen.findByRole('button', { name: 'Edit Openai Chatgpt' }));
  const edit = await screen.findByRole('form', { name: 'Edit Openai Chatgpt' });
  const amount = within(edit).getByLabelText('Amount (R)');
  await user.clear(amount);
  await user.type(amount, '400');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Openai Chatgpt updated')).toBeInTheDocument();
  expect((await store.recurringRules.list())[0]).toMatchObject({ amountCents: 40_000 });

  await open();
  await user.click(await screen.findByRole('button', { name: 'Pause' }));
  expect(await screen.findByText('Openai Chatgpt paused')).toBeInTheDocument();
  expect(within(list).getByText('Paused')).toBeInTheDocument();

  await open();
  await user.click(await screen.findByRole('button', { name: 'Resume' }));
  expect(await screen.findByText('Openai Chatgpt resumed')).toBeInTheDocument();

  await open();
  await user.click(await screen.findByRole('button', { name: 'Delete Openai Chatgpt' }));
  await user.click(await screen.findByRole('button', { name: 'Delete' }));
  expect(await screen.findByText('Openai Chatgpt deleted')).toBeInTheDocument();
  expect(await store.recurringRules.list()).toHaveLength(0);
});

it('shows a summary on Home once there are items', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/subscriptions" />);
  await user.click(await screen.findByRole('button', { name: 'Add Openai Chatgpt' }));
  await screen.findByText('Openai Chatgpt added');
  await user.click(screen.getAllByRole('link', { name: /Home/ })[0]!);
  expect(
    await screen.findByRole('link', { name: /Bills & subscriptions.*1 of 1 paid/ }),
  ).toBeInTheDocument();
});

it('keeps each account’s bills apart', async () => {
  localStorage.clear();
  const rf = await createAccount(store, {
    name: 'Redline Faith',
    type: 'current',
    workspace: 'business',
    openingBalanceCents: 0,
    openingBalanceDate: addDays(start, -40),
    includeInSpendable: true,
  });
  await createTransaction(store, {
    accountId: rf.id,
    date: start,
    description: 'Adobe Creative Cloud',
    amountCents: 25_000,
    type: 'expense',
    categoryId: 'cat-biz-software',
  });
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/subscriptions" />);

  // Main's ChatGPT, added from the suggestions, goes on Main.
  await user.click(await screen.findByRole('button', { name: 'Add Openai Chatgpt' }));
  await screen.findByText('Openai Chatgpt added');
  const main = (await store.accounts.list()).find((a) => a.name === 'Main')!;
  expect((await store.recurringRules.list())[0]).toMatchObject({ accountId: main.id });

  // Switch Bills to Redline Faith and add its bill there.
  await user.click(screen.getByRole('button', { name: /^Show account/ }));
  await user.click(await screen.findByRole('radio', { name: /Redline Faith/ }));
  expect(await screen.findByText('No bills for Redline Faith yet.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Add a bill' }));
  expect(screen.getByLabelText('Account')).toHaveValue(rf.id);
  await user.type(screen.getByLabelText('Name'), 'Adobe');
  await user.type(screen.getByLabelText('Amount (R)'), '250');
  const date = screen.getByLabelText('Date it goes off');
  await user.clear(date);
  await user.type(date, start);
  await user.click(screen.getByRole('button', { name: 'Add to list' }));
  await screen.findByText('Adobe added');
  const adobe = (await store.recurringRules.list()).find((r) => r.name === 'Adobe')!;
  expect(adobe).toMatchObject({ accountId: rf.id, workspace: 'business' });
  const list = screen.getByText('Your list').closest('section')!;
  expect(await within(list).findByText('Adobe')).toBeInTheDocument();
  expect(within(list).queryByText('Openai Chatgpt')).not.toBeInTheDocument();

  // All: one list per account.
  await user.click(screen.getByRole('button', { name: /^Show account/ }));
  await user.click(await screen.findByRole('radio', { name: /All/ }));
  expect(await screen.findByRole('list', { name: 'Main bills' })).toHaveTextContent(
    'Openai Chatgpt',
  );
  expect(screen.getByRole('list', { name: 'Redline Faith bills' })).toHaveTextContent('Adobe');
});
