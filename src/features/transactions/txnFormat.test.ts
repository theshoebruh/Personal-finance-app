import type { Account } from '@/domain/models';
import { dayLabel, defaultAccountFor, signedAmount } from './txnFormat';

const acc = (id: string, over: Partial<Account> = {}): Account =>
  ({
    id,
    name: id,
    type: 'current',
    workspace: 'personal',
    currency: 'ZAR',
    openingBalanceCents: 0,
    openingBalanceDate: '2026-01-01',
    includeInSpendable: true,
    active: true,
    isDemo: false,
    createdAt: '',
    updatedAt: '',
    ...over,
  }) as Account;

describe('defaultAccountFor', () => {
  const business = acc('biz', { workspace: 'business' });
  const savings = acc('save', { type: 'savings', includeInSpendable: false });
  const main = acc('main');

  it('skips business and savings accounts for the first personal spendable one', () => {
    expect(defaultAccountFor([business, savings, main], '')).toBe('main');
  });
  it('prefers the account chosen on Home when it is personal and spendable', () => {
    const other = acc('other');
    expect(defaultAccountFor([main, other], 'other')).toBe('other');
    expect(defaultAccountFor([business, main], 'biz')).toBe('main');
  });
  it('falls back to the first open account', () => {
    expect(defaultAccountFor([acc('old', { active: false }), business], '')).toBe('biz');
    expect(defaultAccountFor([], '')).toBe('');
  });
});

it('formats signed amounts with a real minus sign', () => {
  expect(signedAmount(-12_000)).toMatch(/^−R/);
  expect(signedAmount(250_000)).toMatch(/^\+R/);
});

it('labels days relative to today', () => {
  expect(dayLabel('2026-12-08', '2026-12-08')).toBe('Today');
  expect(dayLabel('2026-12-07', '2026-12-08')).toBe('Yesterday');
  expect(dayLabel('2026-12-01', '2026-12-08')).toMatch(/Tue.*1.*Dec/);
  expect(dayLabel('2025-12-01', '2026-12-08')).toMatch(/2025/);
});
