import {
  type BudgetGroup,
  type Category,
  MAX_BUDGET_GROUPS,
  budgetGroupSchema,
  categorySchema,
} from '@/domain/models';
import type { FinanceStore } from '@/data/repositories/types';
import { type Clock, DomainError, systemClock } from './common';

/**
 * A business account (an account in the business workspace, like Redline Faith) has its own
 * categories, shown on its own Home view. Your personal budget sees only the money you move into
 * it, as "Business funding" in a group named after the business.
 */

/** Business spending categories (fixed ids so every device creates the same ones). */
export const BUSINESS_EXPENSE_CATEGORIES: readonly [string, string][] = [
  ['cat-biz-clothing', 'Clothing & garments'],
  ['cat-biz-prints', 'Prints'],
  ['cat-biz-editing', 'Editing software'],
  ['cat-biz-food', 'Food at events'],
  ['cat-biz-other', 'Other business costs'],
];
/** Money coming into the business account. */
export const BUSINESS_INCOME_CATEGORIES: readonly [string, string][] = [
  ['cat-biz-revenue', 'Sales / revenue'],
  ['cat-biz-funding-in', 'Money from you'],
];
import { BUSINESS_FUNDING_CATEGORY_ID, BUSINESS_GROUP_ID } from '@/domain/defaults';
export { BUSINESS_FUNDING_CATEGORY_ID, BUSINESS_GROUP_ID };

function businessCategory(
  id: string,
  name: string,
  kind: Category['kind'],
  existing: Category | undefined,
  now: string,
): Category {
  if (existing) return { ...existing, archived: false, workspace: 'business', updatedAt: now };
  return categorySchema.parse({
    id,
    name,
    kind,
    group: kind === 'income' ? 'business_income' : 'business_expense',
    workspace: 'business',
    budgetGroupId: null,
    archived: false,
    isDemo: false,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Sets up a business: its spending and income categories (brought back if hidden), and on the
 * personal side a group named after the business holding a "Business funding" category. Safe to
 * run again: nothing is duplicated and names you changed are kept.
 */
export async function setUpBusiness(
  store: FinanceStore,
  input: { name: string },
  clock: Clock = systemClock,
): Promise<{ group: BudgetGroup }> {
  const name = input.name.trim() || 'Business';
  const now = clock.now();
  const [categories, groups] = await Promise.all([
    store.categories.list(),
    store.budgetGroups.list(),
  ]);
  const byId = new Map(categories.map((c) => [c.id, c]));

  let group =
    groups.find((g) => g.id === BUSINESS_GROUP_ID) ??
    groups.find((g) => g.kind === 'spending' && g.name.trim().toLowerCase() === name.toLowerCase());
  if (!group) {
    if (groups.length >= MAX_BUDGET_GROUPS) {
      throw new DomainError(`You already have ${MAX_BUDGET_GROUPS} groups. Delete one first.`);
    }
    const used = new Set(groups.map((g) => g.colour));
    const colour = [6, 5, 4, 3, 2, 1].find((c) => !used.has(c)) ?? 6;
    const order = Math.max(
      -1,
      ...groups.filter((g) => g.kind === 'spending').map((g) => g.sortOrder),
    );
    group = budgetGroupSchema.parse({
      id: BUSINESS_GROUP_ID,
      name,
      kind: 'spending',
      colour,
      targetPercent: 0,
      sortOrder: Math.min(899, order + 1),
      isDemo: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  const funding = byId.get(BUSINESS_FUNDING_CATEGORY_ID);
  const fundingCategory: Category = funding
    ? { ...funding, archived: false, budgetGroupId: group.id, updatedAt: now }
    : categorySchema.parse({
        id: BUSINESS_FUNDING_CATEGORY_ID,
        name: 'Business funding',
        kind: 'expense',
        group: 'business_expense',
        workspace: 'personal',
        budgetGroupId: group.id,
        archived: false,
        isDemo: false,
        createdAt: now,
        updatedAt: now,
      });

  await store.atomic(async () => {
    await store.budgetGroups.put(group);
    await store.categories.bulkPut([
      ...BUSINESS_EXPENSE_CATEGORIES.map(([id, n]) =>
        businessCategory(id, n, 'expense', byId.get(id), now),
      ),
      ...BUSINESS_INCOME_CATEGORIES.map(([id, n]) =>
        businessCategory(id, n, 'income', byId.get(id), now),
      ),
      fundingCategory,
    ]);
  });
  return { group };
}

/** Whether a business has been set up (its categories exist and aren't hidden). */
export function businessIsSetUp(categories: readonly Category[]): boolean {
  return categories.some((c) => c.id === BUSINESS_FUNDING_CATEGORY_ID && !c.archived);
}

/** Add a category for the business account. */
export async function addBusinessCategory(
  store: FinanceStore,
  input: { name: string; kind: Category['kind'] },
  clock: Clock = systemClock,
): Promise<Category> {
  const name = input.name.trim();
  if (!name) throw new DomainError('Enter a name.');
  const clash = (await store.categories.list()).find(
    (c) =>
      !c.archived &&
      c.workspace === 'business' &&
      c.kind === input.kind &&
      c.name.trim().toLowerCase() === name.toLowerCase(),
  );
  if (clash) throw new DomainError(`There is already a business category called “${clash.name}”.`);
  const now = clock.now();
  return store.categories.put(
    businessCategory(`cat-biz-${crypto.randomUUID()}`, name, input.kind, undefined, now),
  );
}
