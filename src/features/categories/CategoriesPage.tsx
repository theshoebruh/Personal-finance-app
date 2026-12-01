import { useState, type FormEvent } from 'react';
import { useApp, useFinanceData } from '@/app/AppContext';
import { type BudgetGroup, type Category, type GoalMode, MAX_BUDGET_GROUPS } from '@/domain/models';
import { type Cents, centsToDecimalString, parseAmountToCents } from '@/domain/money';
import { GROUP_IDS } from '@/domain/defaults';
import { groupIdForCategory } from '@/domain/calculations/buckets';
import {
  addCategory,
  addGroup,
  addSuggestedCategories,
  deleteGroup,
  missingSuggestions,
  moveCategory,
  renameCategory,
  renameGroup,
  setCategoryArchived,
  MAX_GOAL_CENTS,
  setGoalMode,
  setGroupAmounts,
  setGroupTargets,
} from '@/services/categoriesService';
import { Alert, Card, Loading, Money, useStatus } from '@/components/ui';
import { addBusinessCategory, businessIsSetUp, setUpBusiness } from '@/services/businessService';
import { useConfirm } from '@/components/ConfirmDialog';
import { PageHeader } from '@/components/PageHeader';
import { groupColour, groupHint } from '../home/useBuckets';

type Run = ReturnType<typeof useStatus>['run'];

/** Needs, Wants and Savings can be renamed but not deleted; the leftover group never. */
const BUILT_IN = new Set<string>([GROUP_IDS.needs, GROUP_IDS.wants, GROUP_IDS.savings]);

function GoalsForm({
  groups,
  onSave,
}: {
  groups: BudgetGroup[];
  onSave: (t: Record<string, number>) => void;
}) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(groups.map((g) => [g.id, String(g.targetPercent)])),
  );
  const parsed = Object.fromEntries(groups.map((g) => [g.id, Number(values[g.id] ?? 0)]));
  const total = Math.round(groups.reduce((s, g) => s + (parsed[g.id] || 0), 0) * 100) / 100;
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave(parsed);
      }}
    >
      <div className="goal-inputs">
        {groups.map((g) => (
          <label key={g.id} className="goal-input">
            <span>
              <span className={`swatch chart-${groupColour(g)}`} aria-hidden="true" /> {g.name}
            </span>
            <span className="input-suffix">
              <input
                inputMode="decimal"
                value={values[g.id] ?? ''}
                aria-label={`${g.name} goal (% of income)`}
                onChange={(e) => setValues((v) => ({ ...v, [g.id]: e.target.value }))}
              />
              %
            </span>
          </label>
        ))}
      </div>
      <div className="row-between">
        <span className={total === 100 ? 'small positive' : 'small negative'} aria-live="polite">
          Total {total}%{total === 100 ? '' : ' — needs to be 100%'}
        </span>
        <button type="submit" className="btn btn-primary" disabled={total !== 100}>
          Save goals
        </button>
      </div>
    </form>
  );
}

/** Goals as fixed Rand amounts per period; compared with the monthly salary when one is set. */
function AmountGoalsForm({
  groups,
  salaryCents,
  onSave,
}: {
  groups: BudgetGroup[];
  salaryCents: Cents;
  onSave: (a: Record<string, Cents>) => void;
}) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      groups.map((g) => [g.id, g.targetCents == null ? '' : centsToDecimalString(g.targetCents)]),
    ),
  );
  const parsed = Object.fromEntries(
    groups.map((g) => {
      const text = (values[g.id] ?? '').trim();
      return [g.id, text === '' ? 0 : parseAmountToCents(text)];
    }),
  );
  const invalid = groups.filter((g) => {
    const v = parsed[g.id];
    return v == null || v < 0 || v > MAX_GOAL_CENTS;
  });
  const total = groups.reduce((s, g) => s + (parsed[g.id] ?? 0), 0);
  const diff = salaryCents - total;
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave(parsed as Record<string, Cents>);
      }}
    >
      <div className="goal-inputs">
        {groups.map((g) => (
          <label key={g.id} className="goal-input">
            <span>
              <span className={`swatch chart-${groupColour(g)}`} aria-hidden="true" /> {g.name}
            </span>
            <span className="input-suffix">
              R
              <input
                inputMode="decimal"
                value={values[g.id] ?? ''}
                placeholder="0"
                aria-label={`${g.name} goal (Rand)`}
                aria-invalid={invalid.includes(g) || undefined}
                onChange={(e) => setValues((v) => ({ ...v, [g.id]: e.target.value }))}
              />
            </span>
          </label>
        ))}
      </div>
      <div className="row-between">
        <span className="small" aria-live="polite">
          {invalid.length > 0 ? (
            <span className="negative">Check the amount for {invalid[0]!.name}</span>
          ) : (
            <>
              Total <Money cents={total} />
              {salaryCents > 0 &&
                (diff === 0 ? (
                  <span className="positive"> · matches your salary</span>
                ) : diff > 0 ? (
                  <span className="muted">
                    {' '}
                    · <Money cents={diff} /> of your salary not planned
                  </span>
                ) : (
                  <span className="negative">
                    {' '}
                    · <Money cents={-diff} /> more than your salary
                  </span>
                ))}
            </>
          )}
        </span>
        <button type="submit" className="btn btn-primary" disabled={invalid.length > 0}>
          Save goals
        </button>
      </div>
    </form>
  );
}

function GoalModeSwitch({ value, onChange }: { value: GoalMode; onChange: (m: GoalMode) => void }) {
  const options: [GoalMode, string][] = [
    ['percent', '% of income'],
    ['amount', 'Rand amounts'],
  ];
  return (
    <div className="segmented" role="group" aria-label="Set goals as">
      {options.map(([m, label]) => (
        <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function InlineRename({
  value,
  label,
  onSave,
  onCancel,
}: {
  value: string;
  label: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(value);
  return (
    <form
      className="cat-rename"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name);
      }}
    >
      <input value={name} autoFocus aria-label={label} onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="btn btn-sm btn-primary">
        Save
      </button>
      <button type="button" className="btn btn-sm" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function CategoryRow({
  cat,
  groupId,
  spending,
  run,
  movable = true,
}: {
  cat: Category;
  /** The group it's listed under, or "income". */
  groupId: string;
  spending: BudgetGroup[];
  run: Run;
  /** Business categories stay with the business: no group picker. */
  movable?: boolean;
}) {
  const { store } = useApp();
  const [editing, setEditing] = useState(false);
  return (
    <li className="cat-row">
      {editing ? (
        <InlineRename
          value={cat.name}
          label={`New name for ${cat.name}`}
          onCancel={() => setEditing(false)}
          onSave={(name) =>
            void run(async () => {
              await renameCategory(store, cat.id, name);
              setEditing(false);
            }, 'Renamed')
          }
        />
      ) : (
        <>
          <button
            type="button"
            className="cat-name"
            onClick={() => setEditing(true)}
            aria-label={`Rename ${cat.name}`}
          >
            {cat.name}
          </button>
          <span className="cat-actions">
            {cat.kind === 'expense' && movable && (
              <>
                <label className="visually-hidden" htmlFor={`move-${cat.id}`}>
                  Group for {cat.name}
                </label>
                <select
                  id={`move-${cat.id}`}
                  className="select-sm"
                  value={groupId}
                  onChange={(e) =>
                    void run(
                      () => moveCategory(store, cat.id, e.target.value),
                      `${cat.name} moved to ${spending.find((g) => g.id === e.target.value)?.name ?? 'another group'}`,
                    )
                  }
                >
                  {spending.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </>
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              aria-label={`Hide ${cat.name}`}
              onClick={() =>
                void run(() => setCategoryArchived(store, cat.id, true), `${cat.name} hidden`)
              }
            >
              Hide
            </button>
          </span>
        </>
      )}
    </li>
  );
}

function AddCategory({ groupId, label, run }: { groupId: string; label: string; run: Run }) {
  const { store } = useApp();
  const [name, setName] = useState('');
  return (
    <form
      className="cat-add"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await addCategory(store, { name, groupId });
          setName('');
        }, `Added to ${label}`);
      }}
    >
      <input
        value={name}
        placeholder="New category"
        aria-label={`New ${label} category`}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" className="btn btn-sm" disabled={!name.trim()}>
        Add
      </button>
    </form>
  );
}

function GroupCard({
  group,
  cats,
  spending,
  run,
}: {
  group: BudgetGroup;
  cats: Category[];
  spending: BudgetGroup[];
  run: Run;
}) {
  const { store } = useApp();
  const confirm = useConfirm();
  const [renaming, setRenaming] = useState(false);
  const percentMode = (useFinanceData()?.settings.goalMode ?? 'percent') === 'percent';
  const hint = groupHint(group);
  const canDelete = !BUILT_IN.has(group.id);
  return (
    <Card
      title={`${group.name} · ${cats.length}`}
      action={
        <span className="cat-actions">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-label={`Rename group ${group.name}`}
            onClick={() => setRenaming(true)}
          >
            Rename
          </button>
          {canDelete && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              aria-label={`Delete group ${group.name}`}
              onClick={() =>
                void (async () => {
                  const ok = await confirm({
                    title: `Delete the ${group.name} group?`,
                    message:
                      percentMode && group.targetPercent > 0
                        ? `Its ${group.targetPercent}% goal moves to what’s left over. Categories must be moved or hidden first.`
                        : 'Categories must be moved or hidden first.',
                    confirmLabel: 'Delete group',
                    danger: true,
                  });
                  if (ok) await run(() => deleteGroup(store, group.id), `${group.name} deleted`);
                })()
              }
            >
              Delete
            </button>
          )}
        </span>
      }
    >
      {renaming ? (
        <InlineRename
          value={group.name}
          label={`New name for the ${group.name} group`}
          onCancel={() => setRenaming(false)}
          onSave={(name) =>
            void run(async () => {
              await renameGroup(store, group.id, name);
              setRenaming(false);
            }, 'Group renamed')
          }
        />
      ) : (
        hint && <p className="xs faint">{hint}</p>
      )}
      <ul className="list cat-list">
        {cats.map((c) => (
          <CategoryRow key={c.id} cat={c} groupId={group.id} spending={spending} run={run} />
        ))}
      </ul>
      <AddCategory groupId={group.id} label={group.name} run={run} />
    </Card>
  );
}

/** Categories for a business account (like Redline Faith), kept apart from the personal groups. */
function BusinessCard({
  name,
  categories,
  run,
}: {
  name: string;
  categories: Category[];
  run: Run;
}) {
  const { store } = useApp();
  const [newName, setNewName] = useState('');
  const [kind, setKind] = useState<Category['kind']>('expense');
  const biz = categories
    .filter((c) => c.workspace === 'business' && !c.budgetGroupId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const spend = biz.filter((c) => !c.archived && c.kind === 'expense');
  const income = biz.filter((c) => !c.archived && c.kind === 'income');
  const setUp = businessIsSetUp(categories);
  return (
    <Card title={`${name} (business account)`}>
      <p className="xs faint">
        Used for {name}’s own transactions, which have their own view on Home. Money you move into
        it from your other accounts counts as Business funding in your personal budget.
      </p>
      {!setUp && (
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() =>
              void run(() => setUpBusiness(store, { name }), `${name} categories added`)
            }
          >
            Set up {name}’s categories
          </button>
        </div>
      )}
      {spend.length > 0 && (
        <>
          <h3 className="small">Spending</h3>
          <ul className="list cat-list">
            {spend.map((c) => (
              <CategoryRow key={c.id} cat={c} groupId="" spending={[]} run={run} movable={false} />
            ))}
          </ul>
        </>
      )}
      {income.length > 0 && (
        <>
          <h3 className="small">Money in</h3>
          <ul className="list cat-list">
            {income.map((c) => (
              <CategoryRow key={c.id} cat={c} groupId="" spending={[]} run={run} movable={false} />
            ))}
          </ul>
        </>
      )}
      {setUp && (
        <form
          className="cat-add"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await addBusinessCategory(store, { name: newName, kind });
              setNewName('');
            }, `Added to ${name}`);
          }}
        >
          <input
            value={newName}
            placeholder="New category"
            aria-label={`New ${name} category`}
            onChange={(e) => setNewName(e.target.value)}
          />
          <label className="visually-hidden" htmlFor="biz-kind">
            Kind
          </label>
          <select
            id="biz-kind"
            className="select-sm"
            value={kind}
            onChange={(e) => setKind(e.target.value as Category['kind'])}
          >
            <option value="expense">Spending</option>
            <option value="income">Money in</option>
          </select>
          <button type="submit" className="btn btn-sm" disabled={!newName.trim()}>
            Add
          </button>
        </form>
      )}
    </Card>
  );
}

function AddGroupForm({ run, full }: { run: Run; full: boolean }) {
  const { store } = useApp();
  const [name, setName] = useState('');
  return (
    <Card title="Add a group">
      <p className="small muted">
        For example “Business”, “Car” or “Kids”. New groups start with no goal: give them one above.
      </p>
      {full ? (
        <p className="small">You have the maximum of {MAX_BUDGET_GROUPS} groups.</p>
      ) : (
        <form
          className="cat-add"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await addGroup(store, { name });
              setName('');
            }, 'Group added');
          }}
        >
          <input
            value={name}
            placeholder="Group name"
            aria-label="New group name"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="btn btn-sm" disabled={!name.trim()}>
            Add group
          </button>
        </form>
      )}
    </Card>
  );
}

export function CategoriesPage() {
  const { store } = useApp();
  const data = useFinanceData();
  const { run, statusNode } = useStatus();
  if (!data) return <Loading />;
  const groups = data.budgetGroups;
  const spending = groups.filter((g) => g.kind === 'spending');
  const spendingIds = new Set(spending.map((g) => g.id));
  // Business-workspace categories belong to the hidden Business feature unless put in a group.
  const visible = data.categories.filter((c) => c.workspace !== 'business' || c.budgetGroupId);
  const byName = (a: Category, b: Category) => a.name.localeCompare(b.name);
  const inGroup = (groupId: string) =>
    visible
      .filter(
        (c) =>
          !c.archived && c.kind === 'expense' && groupIdForCategory(c, spendingIds) === groupId,
      )
      .sort(byName);
  const ungrouped = visible
    .filter((c) => !c.archived && c.kind === 'expense' && !groupIdForCategory(c, spendingIds))
    .sort(byName);
  const income = visible
    .filter((c) => !c.archived && c.kind === 'income' && !groupIdForCategory(c, spendingIds))
    .sort(byName);
  const incomeInGroups = visible.filter(
    (c) => !c.archived && c.kind === 'income' && groupIdForCategory(c, spendingIds),
  );
  const hidden = visible.filter((c) => c.archived).sort(byName);
  const suggestions = missingSuggestions(data.categories);
  const goalMode: GoalMode = data.settings.goalMode ?? 'percent';
  const periodWord = data.settings.budgetPeriodMode === 'pay_period' ? 'pay period' : 'month';

  return (
    <>
      <PageHeader title="Categories" subtitle="Your groups and what goes in each" />

      <Card title="Group goals">
        <GoalModeSwitch
          value={goalMode}
          onChange={(m) =>
            void run(
              () => setGoalMode(store, m),
              m === 'amount' ? 'Goals are now Rand amounts' : 'Goals are now % of income',
            )
          }
        />
        {goalMode === 'amount' ? (
          <>
            <p className="small muted">
              How much each group should get per {periodWord}. The last one is what you aim to keep
              unspent.
            </p>
            <AmountGoalsForm
              key={groups.map((g) => `${g.id}:${g.targetCents ?? ''}`).join('|')}
              groups={groups}
              salaryCents={data.settings.monthlySalaryCents}
              onSave={(a) => void run(() => setGroupAmounts(store, a), 'Goals saved')}
            />
          </>
        ) : (
          <>
            <p className="small muted">
              How much of your income each group should get. The last one is what you keep unspent.
            </p>
            <GoalsForm
              key={groups.map((g) => `${g.id}:${g.targetPercent}`).join('|')}
              groups={groups}
              onSave={(t) => void run(() => setGroupTargets(store, t), 'Goals saved')}
            />
          </>
        )}
      </Card>

      {suggestions.length > 0 && (
        <Alert
          tone="info"
          action={
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                void run(() => addSuggestedCategories(store), 'Suggested categories added')
              }
            >
              Add them
            </button>
          }
        >
          {suggestions.length} suggested categories aren’t in your list yet.
        </Alert>
      )}

      {spending.map((g) => (
        <GroupCard key={g.id} group={g} cats={inGroup(g.id)} spending={spending} run={run} />
      ))}

      {ungrouped.length > 0 && (
        <Card title={`Not in a group · ${ungrouped.length}`}>
          <p className="xs faint">Spending here isn’t counted in any group. Move it to one.</p>
          <ul className="list cat-list">
            {ungrouped.map((c) => (
              <CategoryRow key={c.id} cat={c} groupId="" spending={spending} run={run} />
            ))}
          </ul>
        </Card>
      )}

      <AddGroupForm run={run} full={groups.length >= MAX_BUDGET_GROUPS} />

      {data.accounts
        .filter((a) => a.active && a.workspace === 'business')
        .slice(0, 1)
        .map((a) => (
          <BusinessCard key={a.id} name={a.name} categories={data.categories} run={run} />
        ))}

      <Card title={`Income · ${income.length}`}>
        <ul className="list cat-list">
          {income.map((c) => (
            <CategoryRow key={c.id} cat={c} groupId="income" spending={spending} run={run} />
          ))}
        </ul>
        {incomeInGroups.length > 0 && (
          <p className="xs faint">
            {incomeInGroups.map((c) => c.name).join(', ')}: money coming back into a group, so it
            reduces that group instead of counting as income.
          </p>
        )}
        <AddCategory groupId="income" label="Income" run={run} />
      </Card>

      {hidden.length > 0 && (
        <details className="card hidden-cats">
          <summary>Hidden categories ({hidden.length})</summary>
          <ul className="list">
            {hidden.map((c) => (
              <li key={c.id}>
                <span>{c.name}</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    void run(() => setCategoryArchived(store, c.id, false), `${c.name} shown again`)
                  }
                >
                  Show
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="xs faint">
        Tap a name to rename it. Hiding a category keeps its past transactions; it just isn’t
        offered any more. Transactions move with a category when you change its group.
      </p>
      {statusNode}
    </>
  );
}
