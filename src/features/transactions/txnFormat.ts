import { addDays, type IsoDate } from '@/domain/dates';
import { formatZAR } from '@/domain/money';
import type { Account } from '@/domain/models';

/** "−R 120,00" (real minus sign), "+R 2 500,00", or "R 0,00". */
export function signedAmount(cents: number): string {
  const sign = cents < 0 ? '−' : cents > 0 ? '+' : '';
  return `${sign}${formatZAR(Math.abs(cents))}`;
}

const dayFormatter = new Intl.DateTimeFormat('en-ZA', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const dayYearFormatter = new Intl.DateTimeFormat('en-ZA', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** Day header label: "Today", "Yesterday", "Mon 8 Dec" (with the year when it isn't this year). */
export function dayLabel(date: IsoDate, today: IsoDate): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  const d = new Date(`${date}T00:00:00Z`);
  const f = date.slice(0, 4) === today.slice(0, 4) ? dayFormatter : dayYearFormatter;
  return f.format(d).replace(/,/g, '');
}

/** An open, personal account that counts towards spendable money (the everyday account). */
export function isPersonalSpendable(a: Account): boolean {
  return a.active && a.workspace === 'personal' && a.includeInSpendable;
}

/**
 * The account a new transaction starts on: the account chosen on Home when it's a personal
 * spendable one, else the first such account, else the first open account.
 */
export function defaultAccountFor(accounts: readonly Account[], homeAccountId: string): string {
  const home = accounts.find((a) => a.id === homeAccountId);
  if (home && isPersonalSpendable(home)) return home.id;
  return (accounts.find(isPersonalSpendable) ?? accounts.find((a) => a.active))?.id ?? '';
}
