import Dexie from 'dexie';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/app/App';
import { FinanceDb } from '@/data/local-db/db';
import { createDexieStore } from '@/data/repositories/dexieStore';
import type { FinanceStore } from '@/data/repositories/types';
import { ensureInitialised, updateSettings } from '@/services/settingsService';
import { SETTINGS_ID } from '@/domain/models';

let n = 0;
let db: FinanceDb;
let store: FinanceStore;

beforeEach(async () => {
  db = new FinanceDb(`settings-ui-${++n}`);
  store = createDexieStore(db);
  await ensureInitialised(store);
  await updateSettings(store, { budgetPeriodMode: 'calendar_month' });
});

afterEach(async () => {
  cleanup();
  await new Promise((r) => setTimeout(r, 100));
  db.close();
  await Dexie.delete(db.name);
});

it('previews the budget period and switches to payday-to-payday', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/settings?section=pay" />);
  const payday = await screen.findByLabelText('Payday (day of month)');
  await user.clear(payday);
  await user.type(payday, '25');
  expect(screen.getByText(/Current budget period:/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Use payday to payday' }));
  expect(screen.getByLabelText('Budget period')).toHaveValue('pay_period');
  expect(screen.queryByRole('button', { name: 'Use payday to payday' })).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Save settings' }));
  await waitFor(async () =>
    expect(await store.settings.get(SETTINGS_ID)).toMatchObject({
      paydayDayOfMonth: 25,
      budgetPeriodMode: 'pay_period',
    }),
  );
});

it('hides the early-payday date until asked, warns when it moves the period, and removes it', async () => {
  const user = userEvent.setup({ delay: null });
  // Payday on the 29th with an accidental early payday set for today.
  const { todayInAppZone } = await import('@/domain/dates');
  await updateSettings(store, {
    paydayDayOfMonth: 29,
    budgetPeriodMode: 'pay_period',
    nextPaydayOverride: todayInAppZone(),
  });
  render(<App db={db} store={store} initialPath="/settings?section=pay" />);
  const date = await screen.findByLabelText('Salary paid early on');
  expect(date).toBeInTheDocument();
  const day = Number(todayInAppZone().slice(8, 10));
  // Within 10 days before the 29th, today's date replaces this month's payday.
  if (day >= 19 && day < 29) {
    expect(screen.getByRole('status')).toHaveTextContent(/Because of the early payday/);
  }

  await user.click(screen.getByRole('button', { name: 'Remove' }));
  expect(screen.queryByLabelText('Salary paid early on')).not.toBeInTheDocument();
  expect(screen.queryByText(/Because of the early payday/)).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save settings' }));
  await waitFor(async () =>
    expect((await store.settings.get(SETTINGS_ID))?.nextPaydayOverride).toBeNull(),
  );
  expect(
    screen.getByRole('button', { name: 'Salary coming early this month?' }),
  ).toBeInTheDocument();
});

it('lists the sections on the index, opens one, and goes back', async () => {
  const user = userEvent.setup({ delay: null });
  render(<App db={db} store={store} initialPath="/settings" />);
  await user.click(await screen.findByRole('link', { name: /Backup & restore/ }));
  expect(await screen.findByRole('heading', { name: 'Backup & restore' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Download backup file' })).toBeInTheDocument();
  expect(screen.getByText('Restore from file…')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Settings' }));
  expect(
    await screen.findByRole('link', { name: /Salary, payday and budget period/ }),
  ).toBeVisible();
  expect(screen.getByRole('link', { name: /Sync & sign-in/ })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Demo data and deleting data/ })).toBeInTheDocument();
});

it('deep-links to the data section with demo data and the danger zone', async () => {
  render(<App db={db} store={store} initialPath="/settings?section=data" />);
  expect(await screen.findByRole('heading', { name: 'Data & demo' })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Load demo data' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Delete all data…' })).toBeInTheDocument();
  // Deep-linked, so Back is a link to the index.
  expect(document.querySelector('a.back-link')).toHaveAttribute('href', '/settings');
});
