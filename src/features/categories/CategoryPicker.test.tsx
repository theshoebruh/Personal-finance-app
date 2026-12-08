import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { defaultBudgetGroups, seedCategories } from '@/domain/defaults';
import { CategoryPicker } from './CategoryPicker';

const TS = '2026-01-01T00:00:00.000Z';

it('lists categories by group, searches, and returns the choice', async () => {
  const user = userEvent.setup({ delay: null });
  const onSelect = vi.fn();
  const onClose = vi.fn();
  render(
    <CategoryPicker
      title="Category for Spar"
      categories={seedCategories(TS)}
      groups={defaultBudgetGroups(TS)}
      kind="expense"
      workspace="personal"
      value="cat-groceries"
      onSelect={onSelect}
      onClose={onClose}
    />,
  );
  expect(screen.getByRole('radio', { name: 'Groceries' })).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('heading', { name: 'Needs' })).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: 'Salary' })).not.toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: 'Stock & materials' })).not.toBeInTheDocument();

  await user.type(screen.getByLabelText('Search categories'), 'eat');
  expect(screen.queryByRole('radio', { name: 'Groceries' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('radio', { name: /Eating out/ }));
  expect(onSelect).toHaveBeenCalledWith('cat-eating-out');
  expect(onClose).toHaveBeenCalled();
});
