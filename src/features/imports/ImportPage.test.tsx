import Dexie from 'dexie';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app/App';
import { FinanceDb } from '@/data/local-db/db';
import { createDexieStore } from '@/data/repositories/dexieStore';
import type { FinanceStore } from '@/data/repositories/types';
import { createAccount } from '@/services/accountsService';
import { ensureInitialised } from '@/services/settingsService';
import { makeXlsx } from '@/test/xlsx';

let n = 0;
let db: FinanceDb;
let store: FinanceStore;

const CSV = `Date,Description,Amount
2026-03-01,SALARY,12000.00
2026-03-02,COFFEE,-35.00
2026-03-02,COFFEE,-35.00
bad,BROKEN,1
`;

beforeEach(async () => {
  db = new FinanceDb(`import-ui-${++n}`);
  store = createDexieStore(db);
  await ensureInitialised(store);
  await createAccount(store, {
    name: 'Capitec main',
    type: 'current',
    workspace: 'personal',
    openingBalanceCents: 0,
    openingBalanceDate: '2026-03-01',
    includeInSpendable: true,
  });
});

afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

type User = ReturnType<typeof userEvent.setup>;

/** Steps 1–2: choose the account and pick a file. */
async function chooseAccountAndFile(user: User, file: File, account = 'Capitec main') {
  await user.click(await screen.findByRole('radio', { name: new RegExp(account) }));
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await user.upload(await screen.findByLabelText('Statement file (CSV or Excel)'), file);
}

/** Steps 1–3: through to the review step. */
async function goToReview(user: User, file: File, account?: string) {
  await chooseAccountAndFile(user, file, account);
  await user.click(await screen.findByRole('button', { name: 'Looks right' }));
  return screen.findByRole('region', { name: /review and import/i });
}

it('imports a CSV after review and can undo it', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/import" />);
  const review = await goToReview(user, new File([CSV], 'march.csv', { type: 'text/csv' }));
  expect(within(review).getByText(/Identical to line 3/)).toBeInTheDocument();
  expect(within(review).getByText(/Unreadable date "bad"/)).toBeInTheDocument();
  expect(within(review).getByRole('checkbox', { name: /Import line 5/ })).toBeDisabled();

  // Untick one of the identical coffees.
  await user.click(within(review).getByRole('checkbox', { name: /Import line 4/ }));
  await user.click(within(review).getByRole('button', { name: 'Import 2 transactions' }));
  expect(
    await screen.findByRole('heading', { name: 'Imported 2 transactions' }),
  ).toBeInTheDocument();
  await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));

  // History lives behind a "Past imports" row that opens a sheet.
  await user.click(await screen.findByRole('button', { name: /Past imports/ }));
  const history = await screen.findByRole('dialog', { name: 'Import history' });
  expect(await within(history).findByText('march.csv')).toBeInTheDocument();
  expect(within(history).getByText('1 skipped')).toBeInTheDocument();

  await user.click(within(history).getByRole('button', { name: 'Undo import' }));
  const dialog = await screen.findByRole('alertdialog', { name: /Undo import of march\.csv/ });
  await user.click(within(dialog).getByRole('button', { name: 'Undo import' }));
  await waitFor(async () => expect(await store.transactions.list()).toHaveLength(0));
  expect(await within(history).findByText('Undone')).toBeInTheDocument();
});

it('imports an Excel workbook through the same steps', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/import" />);
  // Made-up rows; 46082 = 2026-03-01.
  const workbook = makeXlsx([
    {
      name: 'Statement',
      rows: [
        ['Date', 'Description', 'Amount'],
        [{ date: 46082 }, 'SALARY', 12000],
        [{ date: 46083 }, 'COFFEE', -35],
      ],
    },
  ]);
  const review = await goToReview(
    user,
    new File([workbook], 'march.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  expect(within(review).getByText('SALARY')).toBeInTheDocument();
  await user.click(within(review).getByRole('button', { name: 'Import 2 transactions' }));
  expect(
    await screen.findByRole('heading', { name: 'Imported 2 transactions' }),
  ).toBeInTheDocument();
  await waitFor(async () => expect(await store.transactions.list()).toHaveLength(2));
});

it('explains that old .xls workbooks need saving as .xlsx or CSV', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/import" />);
  // The picker only offers CSV and .xlsx files; the message is a safety net past that filter.
  await chooseAccountAndFile(user, new File(['x'], 'statement.xls', { type: 'text/csv' }));
  expect(await screen.findByText(/Save it as an Excel workbook \(\.xlsx\)/)).toBeInTheDocument();
});

it('suggests a transfer in review and imports it as one when chosen', async () => {
  const user = userEvent.setup({ delay: null });
  await createAccount(store, {
    name: 'Savings',
    type: 'savings',
    workspace: 'personal',
    openingBalanceCents: 0,
    openingBalanceDate: '2026-03-01',
    includeInSpendable: false,
  });
  render(<App db={db} store={store} initialPath="/import" />);
  const review = await goToReview(
    user,
    new File(['Date,Description,Amount\n2026-03-05,TRANSFER TO SAVINGS,-2160.00\n'], 'm.csv', {
      type: 'text/csv',
    }),
  );
  const list = within(review).getByRole('list', { name: 'Rows to import' });
  expect(within(list).getByText('Possible transfer')).toBeInTheDocument();
  await user.selectOptions(
    await within(review).findByLabelText('Import as'),
    'Transfer to Savings',
  );
  await user.click(within(review).getByRole('button', { name: 'Import 1 transaction' }));
  expect(await screen.findByText(/1 as transfer between your accounts/)).toBeInTheDocument();
  await waitFor(async () => {
    const txns = await store.transactions.list();
    expect(txns.map((t) => t.type)).toEqual(['transfer', 'transfer']);
  });
});

describe('guided stepper', () => {
  it('shows where you are, explains how to get a CSV, and goes back a step', async () => {
    const user = userEvent.setup({ delay: null });
    render(<App db={db} store={store} initialPath="/import" />);
    const progress = await screen.findByRole('navigation', { name: 'Import progress' });
    expect(within(progress).getByText('Step 1 of 5')).toBeInTheDocument();
    // With one account it is already chosen.
    expect(await screen.findByRole('radio', { name: /Capitec main/ })).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(within(progress).getByText('Step 2 of 5')).toBeInTheDocument();
    // Steps 2–4 are a focused flow: the tab bar is hidden.
    expect(document.querySelector('.app-shell')).toHaveAttribute('data-flow', 'focus');
    expect(screen.getByRole('heading', { name: 'Choose the statement file' })).toHaveFocus();
    expect(screen.getByText(/How do I get a CSV from my bank/)).toBeInTheDocument();
    expect(screen.getByText('Save to Files')).toBeInTheDocument();
    expect(screen.getByText('Capitec main')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(within(progress).getByText('Step 1 of 5')).toBeInTheDocument();
    expect(document.querySelector('.app-shell')).not.toHaveAttribute('data-flow', 'focus');
    expect(progress.querySelector('[aria-current="step"]')?.textContent?.replace(/\s+/g, ' ')).toBe(
      'Choose the account',
    );
  });

  it('shows the first row in plain words before review, and lets you change columns', async () => {
    const user = userEvent.setup({ delay: null });
    render(<App db={db} store={store} initialPath="/import" />);
    await chooseAccountAndFile(user, new File([CSV], 'march.csv', { type: 'text/csv' }));
    expect(
      await screen.findByRole('heading', { name: 'Does this look right?' }),
    ).toBeInTheDocument();
    const sample = screen.getByRole('region', { name: 'First row, as we read it' });
    expect(within(sample).getByText('SALARY')).toBeInTheDocument();
    expect(within(sample).getByText(/\+R\s?12\s?000,00/)).toBeInTheDocument();
    expect(screen.getByText(/4 rows from/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Change columns…' }));
    expect(screen.getByLabelText('Description')).toBeInTheDocument();
    // The first rows show as cards (one per row), each column labelled.
    const preview = screen.getByRole('list', { name: 'File preview' });
    expect(within(preview).getAllByRole('listitem')).toHaveLength(3);
    expect(within(preview).getAllByText('SALARY')).toHaveLength(1);

    // Cancelling after a file was read asks first; keeping going stays put.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    let dialog = await screen.findByRole('alertdialog', { name: 'Stop this import?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('heading', { name: 'Does this look right?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    dialog = await screen.findByRole('alertdialog', { name: 'Stop this import?' });
    await user.click(within(dialog).getByRole('button', { name: 'Stop import' }));
    expect(await screen.findByText('Step 1 of 5')).toBeInTheDocument();
  });

  it('ends on a results screen that leads to the transactions to review or Home', async () => {
    const user = userEvent.setup({ delay: null });
    render(<App db={db} store={store} initialPath="/import" />);
    const review = await goToReview(user, new File([CSV], 'march.csv', { type: 'text/csv' }));
    await user.click(within(review).getByRole('button', { name: 'Import 3 transactions' }));

    const done = await screen.findByRole('region', { name: 'Imported 3 transactions' });
    expect(within(done).getByText(/Into/)).toHaveTextContent('Capitec main');
    expect(within(done).getByText(/1 couldn’t be read/)).toBeInTheDocument();
    expect(within(done).getByRole('link', { name: 'Review 3 transactions' })).toHaveAttribute(
      'href',
      '/transactions?status=needs_review',
    );
    expect(within(done).getByRole('link', { name: 'Go to Home' })).toHaveAttribute('href', '/');
    expect(screen.getByText('Step 5 of 5')).toBeInTheDocument();

    await user.click(within(done).getByRole('button', { name: 'Import another statement' }));
    expect(screen.getByText('Step 1 of 5')).toBeInTheDocument();
  });
});

it('explains where fees come from and marks fees split off a purchase', async () => {
  const user = userEvent.setup({ delay: null });
  const csv = `Posting Date,Description,Money In,Money Out,Fee,Balance
2026-03-02,SMS Notification Fee,,,-0.70,-0.70
2026-03-03,Card purchase,,-100.00,-2.00,-102.70
`;
  render(<App db={db} store={store} initialPath="/import" />);
  await chooseAccountAndFile(user, new File([csv], 'fees.csv', { type: 'text/csv' }));
  expect(
    await screen.findByText(/imported as their own transactions \(2 fees in this file\)/),
  ).toHaveTextContent('Bank fees come from the “Fee” column');
  expect(screen.getByText(/1 of 1 consecutive rows add up exactly/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Looks right' }));
  const review = await screen.findByRole('region', { name: /review and import/i });
  const list = within(review).getByRole('list', { name: 'Rows to import' });
  const feeRow = within(list).getByText('Fee: Card purchase').closest('li')!;
  expect(within(feeRow).getByText('Bank fee')).toBeInTheDocument();
  // Fees are categorised automatically, and the source is explained.
  expect(
    within(feeRow).getByRole('button', { name: 'Category for line 3: Bank fees' }),
  ).toBeInTheDocument();
  expect(within(feeRow).getByText('Charged on this purchase')).toBeInTheDocument();

  // The category pill opens the picker; choosing a category updates the row.
  await user.click(within(feeRow).getByRole('button', { name: /Category for line 3/ }));
  const picker = await screen.findByRole('dialog', { name: 'Category for line 3' });
  await user.click(within(picker).getByRole('radio', { name: 'Uncategorised' }));
  expect(
    await within(feeRow).findByRole('button', { name: 'Category for line 3: Uncategorised' }),
  ).toBeInTheDocument();
  await user.click(within(feeRow).getByRole('button', { name: /Category for line 3/ }));
  await user.click(
    within(await screen.findByRole('dialog', { name: 'Category for line 3' })).getByRole('radio', {
      name: 'Bank fees',
    }),
  );
  expect(
    await within(feeRow).findByRole('button', { name: 'Category for line 3: Bank fees' }),
  ).toBeInTheDocument();
  await user.click(within(review).getByRole('button', { name: 'Import 3 transactions' }));
  expect(
    await screen.findByRole('heading', { name: 'Imported 3 transactions' }),
  ).toBeInTheDocument();
});

it('shows a pending purchase that has since posted, and can import it separately', async () => {
  const user = userEvent.setup({ delay: null });
  // Made-up rows in Capitec's layout.
  const header = 'Posting Date,Transaction Date,Description,Money In,Money Out,Fee,Balance';
  const first = [
    header,
    '2026-03-01,2026-03-01 08:00,Salary,5000.00,,,5000.00',
    '2026-03-02,2026-03-02 12:00,Corner shop,,-100.00,,4900.00',
    '2026-03-03,2026-03-03 16:34,(Pending) Game Store Waterfr,,-165.00,,',
  ].join('\n');
  const second = [header, '2026-03-05,2026-03-03 16:34,Game Store Waterf,,-165.00,,4735.00'].join(
    '\n',
  );
  const { unmount } = render(<App db={db} store={store} initialPath="/import" />);
  const review1 = await goToReview(user, new File([first], 'first.csv', { type: 'text/csv' }));
  expect(within(review1).getByText('Pending')).toBeInTheDocument();
  await user.click(within(review1).getByRole('button', { name: 'Import 3 transactions' }));
  expect(await screen.findByText(/1 still pending at your bank/)).toBeInTheDocument();
  unmount();

  render(<App db={db} store={store} initialPath="/import" />);
  const review2 = await goToReview(user, new File([second], 'second.csv', { type: 'text/csv' }));
  expect(within(review2).getByText('Now posted')).toBeInTheDocument();
  expect(within(review2).getByText(/updates it instead of adding it twice/)).toBeInTheDocument();
  await user.click(within(review2).getByRole('button', { name: 'It’s a different transaction' }));
  expect(within(review2).queryByText('Now posted')).not.toBeInTheDocument();
  expect(within(review2).getByText('New')).toBeInTheDocument();
});
