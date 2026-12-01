import type { Account, Category, Transaction } from '../models';
import type { IsoDate } from '../dates';
import type { Cents } from '../money';
import { isActual, isPending } from './balances';
import { asBudgeted } from './budgetDate';

export interface BusinessLine {
  /** Category id, or '' for none; 'transfer-in' / 'transfer-out' for money moved from/to you. */
  key: string;
  name: string;
  cents: Cents;
  count: number;
}

export interface BusinessSummary {
  /** Sales, other income and money moved in from your other accounts. */
  moneyInCents: Cents;
  /** Spending net of refunds, plus money moved back out to your other accounts. */
  spentCents: Cents;
  leftCents: Cents;
  /** Where the money came from, largest first. */
  incomeLines: BusinessLine[];
  /** Spending per category (and money moved out), largest first. */
  spendingLines: BusinessLine[];
  pendingOutCents: Cents;
}

/** A business account's period: what came in and what it was spent on, by category. */
export function businessSummary(input: {
  account: Account;
  categories: readonly Category[];
  transactions: readonly Transaction[];
  start: IsoDate;
  end: IsoDate;
}): BusinessSummary {
  const { account, start, end } = input;
  const names = new Map(input.categories.map((c) => [c.id, c.name]));
  const income = new Map<string, BusinessLine>();
  const spending = new Map<string, BusinessLine>();
  const bump = (m: Map<string, BusinessLine>, key: string, name: string, cents: Cents) => {
    const line = m.get(key) ?? { key, name, cents: 0, count: 0 };
    line.cents += cents;
    line.count += 1;
    m.set(key, line);
  };
  let pendingOut = 0;
  for (const raw of input.transactions) {
    if (raw.accountId !== account.id || !(isActual(raw) || isPending(raw))) continue;
    const t = asBudgeted(raw);
    if (t.date < start || t.date > end) continue;
    const name = (t.categoryId && names.get(t.categoryId)) || 'No category yet';
    if (t.type === 'transfer') {
      if (t.amountCents > 0) bump(income, 'transfer-in', 'Money from you', t.amountCents);
      else bump(spending, 'transfer-out', 'Moved to your accounts', -t.amountCents);
    } else if (t.type === 'income') {
      bump(income, t.categoryId ?? '', name, t.amountCents);
    } else if (t.type === 'expense' || t.type === 'refund') {
      bump(spending, t.categoryId ?? '', name, -t.amountCents);
      if (isPending(t) && t.amountCents < 0) pendingOut -= t.amountCents;
    }
  }
  const sorted = (m: Map<string, BusinessLine>) =>
    [...m.values()].filter((l) => l.cents !== 0).sort((a, b) => b.cents - a.cents);
  const incomeLines = sorted(income);
  const spendingLines = sorted(spending);
  const moneyIn = incomeLines.reduce((s, l) => s + l.cents, 0);
  const spent = spendingLines.reduce((s, l) => s + l.cents, 0);
  return {
    moneyInCents: moneyIn,
    spentCents: spent,
    leftCents: moneyIn - spent,
    incomeLines,
    spendingLines,
    pendingOutCents: pendingOut,
  };
}
