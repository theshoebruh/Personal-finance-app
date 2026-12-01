import Dexie from 'dexie';
import { FinanceDb } from '@/data/local-db/db';
import { createDexieStore } from '@/data/repositories/dexieStore';
import type { FinanceStore } from '@/data/repositories/types';
import { groupSummary, personalTransactions } from '@/domain/calculations/buckets';
import { businessSummary } from '@/domain/calculations/business';
import { createAccount } from './accountsService';
import { ensureInitialised } from './settingsService';
import { createTransaction, createTransfer } from './transactionsService';
import {
  BUSINESS_FUNDING_CATEGORY_ID,
  BUSINESS_GROUP_ID,
  addBusinessCategory,
  businessIsSetUp,
  setUpBusiness,
} from './businessService';

let n = 0;
let db: FinanceDb;
let store: FinanceStore;

beforeEach(async () => {
  db = new FinanceDb(`business-${++n}`);
  store = createDexieStore(db);
  await ensureInitialised(store);
});
afterEach(async () => {
  db.close();
  await Dexie.delete(db.name);
});

describe('setting up a business', () => {
  it('adds its categories and a personal group with Business funding, once', async () => {
    // As in an older setup: "Other business costs" exists but is hidden, under another name.
    const other = (await store.categories.get('cat-biz-other'))!;
    await store.categories.put({ ...other, archived: true, name: 'Misc' });
    expect(businessIsSetUp(await store.categories.list())).toBe(false);

    await setUpBusiness(store, { name: 'Redline Faith' });
    await setUpBusiness(store, { name: 'Redline Faith' }); // again: nothing duplicated

    const groups = await store.budgetGroups.list();
    expect(groups.filter((g) => g.id === BUSINESS_GROUP_ID)).toEqual([
      expect.objectContaining({ name: 'Redline Faith', kind: 'spending', targetPercent: 0 }),
    ]);
    const cats = await store.categories.list();
    expect(businessIsSetUp(cats)).toBe(true);
    expect(cats.find((c) => c.id === BUSINESS_FUNDING_CATEGORY_ID)).toMatchObject({
      name: 'Business funding',
      kind: 'expense',
      workspace: 'personal',
      budgetGroupId: BUSINESS_GROUP_ID,
    });
    const biz = cats.filter((c) => c.workspace === 'business' && !c.archived).map((c) => c.name);
    expect(biz).toEqual(
      expect.arrayContaining([
        'Clothing & garments',
        'Prints',
        'Editing software',
        'Food at events',
        'Misc', // brought back, keeping the name you gave it
        'Sales / revenue',
        'Money from you',
      ]),
    );

    await addBusinessCategory(store, { name: 'Packaging', kind: 'expense' });
    await expect(addBusinessCategory(store, { name: 'prints', kind: 'expense' })).rejects.toThrow(
      /already a business category/,
    );
  });
});

describe('a business account in the budget', () => {
  it('keeps its own spending out of the personal budget and counts money moved in as funding', async () => {
    await setUpBusiness(store, { name: 'Redline Faith' });
    const account = (name: string, workspace: 'personal' | 'business') =>
      createAccount(store, {
        name,
        type: 'current',
        workspace,
        openingBalanceCents: 0,
        openingBalanceDate: '2026-11-01',
        includeInSpendable: true,
      });
    const main = await account('Main', 'personal');
    const rf = await account('Redline Faith', 'business');
    const add = (
      accountId: string,
      cents: number,
      type: 'income' | 'expense',
      categoryId: string,
    ) =>
      createTransaction(store, {
        accountId,
        date: '2026-11-30',
        description: categoryId,
        amountCents: cents,
        type,
        categoryId,
      });
    await add(main.id, 1_200_000, 'income', 'cat-salary');
    await createTransfer(store, {
      fromAccountId: main.id,
      toAccountId: rf.id,
      date: '2026-11-30',
      amountCents: 74_500,
    });
    // Recorded on Main only (the business statement not imported yet), categorised by hand.
    await add(main.id, 10_000, 'expense', BUSINESS_FUNDING_CATEGORY_ID);
    await add(rf.id, 40_000, 'expense', 'cat-biz-prints');
    await add(rf.id, 25_000, 'expense', 'cat-biz-food');
    await add(rf.id, 90_000, 'income', 'cat-biz-revenue');

    const [groups, categories, accounts, transactions] = await Promise.all([
      store.budgetGroups.list(),
      store.categories.list(),
      store.accounts.list(),
      store.transactions.list(),
    ]);
    const NOV = { start: '2026-11-01', end: '2026-11-30' };
    const personal = groupSummary({
      groups,
      categories,
      accounts,
      transactions: personalTransactions(transactions),
      ...NOV,
    });
    expect(personal.incomeCents).toBe(1_200_000);
    expect(personal.expenseCents).toBe(84_500); // R745 + R100 funding; no business spending
    expect(personal.uncategorisedCents).toBe(0);
    expect(personal.lines.find((l) => l.group.id === BUSINESS_GROUP_ID)).toMatchObject({
      actualCents: 84_500,
      categories: [expect.objectContaining({ name: 'Business funding', cents: 84_500 })],
    });

    const business = businessSummary({
      account: rf,
      categories,
      transactions,
      ...NOV,
    });
    expect(business).toMatchObject({
      moneyInCents: 164_500,
      spentCents: 65_000,
      leftCents: 99_500,
    });
    expect(business.spendingLines.map((l) => [l.name, l.cents])).toEqual([
      ['Prints', 40_000],
      ['Food at events', 25_000],
    ]);
    expect(business.incomeLines.map((l) => [l.name, l.cents])).toEqual([
      ['Sales / revenue', 90_000],
      ['Money from you', 74_500],
    ]);
  });
});
