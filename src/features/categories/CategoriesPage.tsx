import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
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
import { Alert, Badge, Card, Loading, Money, useStatus } from '@/components/ui';
import { addBusinessCategory, businessIsSetUp, setUpBusiness } from '@/services/businessService';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { Icon } from '@/components/icons';
import { ListRow } from '@/components/ListRow';
import { PageHeader } from '@/components/PageHeader';
import { Segmented } from '@/components/Segmented';
import { Sheet } from '@/components/Sheet';
import { StickyActions } from '@/components/StickyActions';
import { groupColour, groupHint } from '../home/useBuckets';
import './categories.css';

type Run = ReturnType<typeof useStatus>['run'];

/** Needs, Wants and Savings can be renamed but not deleted; the leftover group never. */
const BUILT_IN = new Set<string>([GROUP_IDS.needs, GROUP_IDS.wants, GROUP_IDS.savings]);

const GOALS_FORM_ID = 'goals-form';

const dotStyle = (g: Pick<BudgetGroup, 'colour'>) =>
  ({ '--dot': `var(--chart-${groupColour(g)})` }) as CSSProperties;

/** What the goal forms report to the page, which owns the sticky Save bar. */
interface GoalsState {
  dirty: boolean;
  canSave: boolean;
}

function GoalLabel({ group }: { group: BudgetGroup }) {
  return (
    <span className="goal-name">
      <span className="dot" style={dotStyle(group)} aria-hidden="true" />
      {group.name}
    </span>
  );
}

function GoalsForm({
  groups,
  onSave,
  onState,
}: {
  groups: BudgetGroup[];
  onSave: (t: Record<string, number>) => void;
  onState: (s: GoalsState) => void;
}) {
  const initial = () => Object.fromEntries(groups.map((g) => [g.id, String(g.targetPercent)]));
  const [values, setValues] = useState(initial);
  const parsed = Object.fromEntries(groups.map((g) => [g.id, Number(values[g.id] ?? 0)]));
  const total = Math.round(groups.reduce((s, g) => s + (parsed[g.id] || 0), 0) * 100) / 100;
  const dirty = groups.some((g) => (values[g.id] ?? '') !== String(g.targetPercent));
  const canSave = total === 100;
  useEffect(() => onState({ dirty, canSave }), [dirty, canSave, onState]);
  return (
    <form
      id={GOALS_FORM_ID}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave(parsed);
      }}
    >
      <div className="goal-grid">
        {groups.map((g) => (
          <label key={g.id} className="goal-field">
            <GoalLabel group={g} />
            <span className="input-with-suffix">
              <input
                inputMode="decimal"
                value={values[g.id] ?? ''}
                aria-label={`${g.name} goal (% of income)`}
                onChange={(e) => setValues((v) => ({ ...v, [g.id]: e.target.value }))}
              />
              <span className="input-suffix" aria-hidden="true">
                %
              </span>
            </span>
          </label>
        ))}
      </div>
      <p className="goal-total" aria-live="polite">
        <Badge kind={total === 100 ? 'paid' : 'late'}>
          Total {total}%{total === 100 ? '' : ' · needs to be 100%'}
        </Badge>
      </p>
    </form>
  );
}

/** Goals as fixed Rand amounts per period; compared with the monthly salary when one is set. */
function AmountGoalsForm({
  groups,
  salaryCents,
  onSave,
  onState,
}: {
  groups: BudgetGroup[];
  salaryCents: Cents;
  onSave: (a: Record<string, Cents>) => void;
  onState: (s: GoalsState) => void;
}) {
  const start = (g: BudgetGroup) =>
    g.targetCents == null ? '' : centsToDecimalString(g.targetCents);
  const [values, setValues] = useState(() =>
    Object.fromEntries(groups.map((g) => [g.id, start(g)])),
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
  const dirty = groups.some((g) => (values[g.id] ?? '') !== start(g));
  const canSave = invalid.length === 0;
  useEffect(() => onState({ dirty, canSave }), [dirty, canSave, onState]);
  return (
    <form
      id={GOALS_FORM_ID}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSave(parsed as Record<string, Cents>);
      }}
    >
      <div className="goal-grid">
        {groups.map((g) => (
          <label key={g.id} className="goal-field">
            <GoalLabel group={g} />
            <span className="goal-prefixed">
              <span className="goal-prefix" aria-hidden="true">
                R
              </span>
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
      <p className="goal-total small" aria-live="polite">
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
      </p>
    </form>
  );
}

/** A small sheet with one name field (rename a group). */
function RenameSheet({
  title,
  value,
  label,
  onSave,
  onClose,
}: {
  title: string;
  value: string;
  label: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(value);
  return (
    <Sheet
      title={title}
      onClose={onClose}
      footer={
        <button
          type="submit"
          form="rename-form"
          className="btn btn-primary btn-lg btn-block"
          disabled={!name.trim() || name.trim() === value}
        >
          Save
        </button>
      }
    >
      <form
        id="rename-form"
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && name.trim() !== value) onSave(name);
        }}
      >
        <label htmlFor="rename-input">Name</label>
        <input
          id="rename-input"
          value={name}
          aria-label={label}
          onChange={(e) => setName(e.target.value)}
        />
      </form>
    </Sheet>
  );
}

/** Tap a category: rename it, move it to another group, or hide it. */
function CategorySheet({
  cat,
  groupId,
  spending,
  movable,
  run,
  onClose,
}: {
  cat: Category;
  groupId: string;
  spending: BudgetGroup[];
  movable: boolean;
  run: Run;
  onClose: () => void;
}) {
  const { store } = useApp();
  const data = useFinanceData();
  const [name, setName] = useState(cat.name);
  const [target, setTarget] = useState(groupId);
  const count = data?.transactions.filter((t) => t.categoryId === cat.id).length ?? 0;
  const canMove = cat.kind === 'expense' && movable && spending.length > 0;
  const renamed = name.trim() !== '' && name.trim() !== cat.name;
  const moved = canMove && target !== groupId && target !== '';
  const targetName = spending.find((g) => g.id === target)?.name ?? 'another group';

  const save = () =>
    void run(
      async () => {
        if (renamed) await renameCategory(store, cat.id, name);
        if (moved) await moveCategory(store, cat.id, target);
        onClose();
      },
      renamed && moved ? 'Saved' : moved ? `${cat.name} moved to ${targetName}` : 'Renamed',
    );

  return (
    <Sheet
      title={cat.name}
      onClose={onClose}
      // Don't open the keyboard: most visits are to move or hide, not rename.
      initialFocus={false}
      footer={
        <button
          type="submit"
          form="cat-sheet-form"
          className="btn btn-primary btn-lg btn-block"
          disabled={!renamed && !moved}
        >
          Save
        </button>
      }
    >
      <p className="cat-sheet-count">
        {count === 0 ? 'No transactions yet' : `${count} transaction${count === 1 ? '' : 's'}`}
        {cat.kind === 'income' ? ' · Income' : ''}
      </p>
      <form
        id="cat-sheet-form"
        className="cat-sheet-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (renamed || moved) save();
        }}
      >
        <div className="field">
          <label htmlFor="cat-sheet-name">Name</label>
          <input
            id="cat-sheet-name"
            value={name}
            aria-label={`New name for ${cat.name}`}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        {canMove && (
          <fieldset className="cat-sheet-groups">
            <legend>Group</legend>
            <div role="radiogroup" aria-label={`Group for ${cat.name}`} className="cat-radio-list">
              {spending.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  role="radio"
                  aria-checked={target === g.id}
                  className="cat-radio"
                  onClick={() => setTarget(g.id)}
                >
                  <span className="dot" style={dotStyle(g)} aria-hidden="true" />
                  <span className="cat-radio-name">{g.name}</span>
                  {target === g.id && <Icon name="check" size={18} />}
                </button>
              ))}
            </div>
            <p className="cat-sheet-note">Its transactions move with it.</p>
          </fieldset>
        )}
      </form>
      <button
        type="button"
        className="btn btn-block cat-sheet-hide"
        aria-label={`Hide ${cat.name}`}
        onClick={() => {
          onClose();
          void run(() => setCategoryArchived(store, cat.id, true), `${cat.name} hidden`);
        }}
      >
        <Icon name="archive" size={18} /> Hide category
      </button>
      <p className="cat-sheet-note">
        Hiding keeps its past transactions; it just isn’t offered any more.
      </p>
    </Sheet>
  );
}

function CategoryRows({
  cats,
  groupId,
  spending,
  run,
  movable = true,
}: {
  cats: Category[];
  /** The group they're listed under, "income", or "" (not in a group / business). */
  groupId: string;
  spending: BudgetGroup[];
  run: Run;
  /** Business categories stay with the business: no group picker. */
  movable?: boolean;
}) {
  const [open, setOpen] = useState<Category | null>(null);
  return (
    <>
      {cats.map((c) => (
        <ListRow
          key={c.id}
          title={c.name}
          ariaLabel={`Rename ${c.name}`}
          hasPopup="dialog"
          onClick={() => setOpen(c)}
        />
      ))}
      {open && (
        <CategorySheet
          key={open.id}
          cat={open}
          groupId={groupId}
          spending={spending}
          movable={movable}
          run={run}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** The last row of a list: type a name and add it. */
function InlineAdd({
  label,
  placeholder = 'New category',
  button = 'Add',
  onAdd,
  extra,
}: {
  label: string;
  placeholder?: string;
  button?: string;
  /** Resolves true when added (the field then clears). */
  onAdd: (name: string) => Promise<boolean>;
  extra?: ReactNode;
}) {
  const [name, setName] = useState('');
  return (
    <li className="list-group-item">
      <form
        className="cat-inline-add"
        onSubmit={(e) => {
          e.preventDefault();
          void (async () => {
            if (await onAdd(name)) setName('');
          })();
        }}
      >
        <Icon name="plus" size={18} />
        <input
          value={name}
          placeholder={placeholder}
          aria-label={label}
          onChange={(e) => setName(e.target.value)}
        />
        {extra}
        <button type="submit" className="btn btn-sm" disabled={!name.trim()}>
          {button}
        </button>
      </form>
    </li>
  );
}

function SectionHead({
  id,
  title,
  count,
  group,
  action,
  hint,
}: {
  id: string;
  title: string;
  count?: number;
  group?: BudgetGroup;
  action?: ReactNode;
  /** One faint line under the title ("Bills and essentials"). */
  hint?: string | null;
}) {
  return (
    <div className="cat-section-head">
      <div className="cat-section-text">
        <h2 id={id} className="cat-section-title">
          {group && <span className="dot" style={dotStyle(group)} aria-hidden="true" />}
          {title}
          {count !== undefined && <span className="cat-count"> · {count}</span>}
        </h2>
        {hint && <p className="cat-section-hint">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

function GroupSection({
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
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const percentMode = (useFinanceData()?.settings.goalMode ?? 'percent') === 'percent';
  const hint = groupHint(group);
  const canDelete = !BUILT_IN.has(group.id);
  const headId = `grp-${group.id}`;
  const actions: SheetAction[] = [
    {
      label: 'Rename group',
      ariaLabel: `Rename group ${group.name}`,
      icon: 'edit',
      onSelect: () => setRenaming(true),
    },
  ];
  if (canDelete) {
    actions.push({
      label: 'Delete group',
      ariaLabel: `Delete group ${group.name}`,
      icon: 'trash',
      tone: 'danger',
      hint: 'Move or hide its categories first',
      confirm: {
        title: `Delete the ${group.name} group?`,
        message:
          percentMode && group.targetPercent > 0
            ? `Its ${group.targetPercent}% goal moves to what’s left over. Categories must be moved or hidden first.`
            : 'Categories must be moved or hidden first.',
        confirmLabel: 'Delete group',
      },
      onSelect: async () => {
        await run(() => deleteGroup(store, group.id), `${group.name} deleted`);
      },
    });
  }
  return (
    <section className="cat-section" aria-labelledby={headId}>
      <SectionHead
        id={headId}
        title={group.name}
        count={cats.length}
        group={group}
        hint={hint}
        action={
          <button
            type="button"
            className="icon-btn icon-btn-ghost"
            aria-label={`More actions for the ${group.name} group`}
            aria-haspopup="dialog"
            onClick={() => setMenu(true)}
          >
            <Icon name="dots" />
          </button>
        }
      />
      <ul className="list-group">
        <CategoryRows cats={cats} groupId={group.id} spending={spending} run={run} />
        <InlineAdd
          label={`New ${group.name} category`}
          onAdd={(name) =>
            run(() => addCategory(store, { name, groupId: group.id }), `Added to ${group.name}`)
          }
        />
      </ul>
      {menu && <ActionSheet title={group.name} actions={actions} onClose={() => setMenu(false)} />}
      {renaming && (
        <RenameSheet
          title={`Rename ${group.name}`}
          value={group.name}
          label={`New name for the ${group.name} group`}
          onClose={() => setRenaming(false)}
          onSave={(name) =>
            void run(async () => {
              await renameGroup(store, group.id, name);
              setRenaming(false);
            }, 'Group renamed')
          }
        />
      )}
    </section>
  );
}

/** Categories for a business account (like Redline Faith), kept apart from the personal groups. */
function BusinessSection({
  name,
  categories,
  run,
}: {
  name: string;
  categories: Category[];
  run: Run;
}) {
  const { store } = useApp();
  const [kind, setKind] = useState<Category['kind']>('expense');
  const biz = categories
    .filter((c) => c.workspace === 'business' && !c.budgetGroupId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const spend = biz.filter((c) => !c.archived && c.kind === 'expense');
  const income = biz.filter((c) => !c.archived && c.kind === 'income');
  const setUp = businessIsSetUp(categories);
  return (
    <section className="cat-section cat-business" aria-labelledby="cat-business">
      <SectionHead id="cat-business" title={`${name} (business account)`} />
      {!setUp && (
        <div className="card cat-business-setup">
          <p>
            Give {name} its own spending and money-in categories, kept out of your personal groups.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-block"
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
          <h3 className="cat-sub-title">Spending</h3>
          <ul className="list-group">
            <CategoryRows cats={spend} groupId="" spending={[]} run={run} movable={false} />
          </ul>
        </>
      )}
      {income.length > 0 && (
        <>
          <h3 className="cat-sub-title">Money in</h3>
          <ul className="list-group">
            <CategoryRows cats={income} groupId="" spending={[]} run={run} movable={false} />
          </ul>
        </>
      )}
      {setUp && (
        <ul className="list-group cat-business-add">
          <InlineAdd
            label={`New ${name} category`}
            onAdd={(n) =>
              run(() => addBusinessCategory(store, { name: n, kind }), `Added to ${name}`)
            }
            extra={
              <>
                <label className="visually-hidden" htmlFor="biz-kind">
                  Kind
                </label>
                <select
                  id="biz-kind"
                  className="select-sm cat-kind"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as Category['kind'])}
                >
                  <option value="expense">Spending</option>
                  <option value="income">Money in</option>
                </select>
              </>
            }
          />
        </ul>
      )}
      <p className="cat-section-foot">
        Used for {name}’s own transactions, which have their own view on Home. Money you move into
        it from your other accounts counts as Business funding in your personal budget.
      </p>
    </section>
  );
}

export function CategoriesPage() {
  const { store } = useApp();
  const data = useFinanceData();
  const { run, statusNode } = useStatus();
  const [goals, setGoals] = useState<GoalsState>({ dirty: false, canSave: false });
  const [resetKey, setResetKey] = useState(0);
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
  const full = groups.length >= MAX_BUDGET_GROUPS;
  const goalsKey =
    goalMode === 'amount'
      ? `a-${resetKey}-${groups.map((g) => `${g.id}:${g.targetCents ?? ''}`).join('|')}`
      : `p-${resetKey}-${groups.map((g) => `${g.id}:${g.targetPercent}`).join('|')}`;

  return (
    <>
      <PageHeader title="Budget & categories" subtitle="Goals, groups and what goes in each" />

      <Card title="Group goals" className="goals-card">
        <Segmented
          label="Set goals as"
          block
          value={goalMode}
          options={[
            { value: 'percent', label: '% of income' },
            { value: 'amount', label: 'Rand amounts' },
          ]}
          onChange={(m) =>
            void run(
              () => setGoalMode(store, m),
              m === 'amount' ? 'Goals are now Rand amounts' : 'Goals are now % of income',
            )
          }
        />
        <p className="goal-hint">
          {goalMode === 'amount'
            ? `How much each group should get per ${periodWord}. The last one is what you aim to keep unspent.`
            : 'How much of your income each group should get. The last one is what you keep unspent.'}
        </p>
        {goalMode === 'amount' ? (
          <AmountGoalsForm
            key={goalsKey}
            groups={groups}
            salaryCents={data.settings.monthlySalaryCents}
            onState={setGoals}
            onSave={(a) => void run(() => setGroupAmounts(store, a), 'Goals saved')}
          />
        ) : (
          <GoalsForm
            key={goalsKey}
            groups={groups}
            onState={setGoals}
            onSave={(t) => void run(() => setGroupTargets(store, t), 'Goals saved')}
          />
        )}
      </Card>

      {goals.dirty && (
        <StickyActions label="Unsaved goals">
          <button
            type="submit"
            form={GOALS_FORM_ID}
            className="btn btn-primary"
            disabled={!goals.canSave}
          >
            Save goals
          </button>
          <button type="button" className="btn" onClick={() => setResetKey((k) => k + 1)}>
            Undo changes
          </button>
        </StickyActions>
      )}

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
        <GroupSection key={g.id} group={g} cats={inGroup(g.id)} spending={spending} run={run} />
      ))}

      {ungrouped.length > 0 && (
        <section className="cat-section" aria-labelledby="cat-ungrouped">
          <SectionHead id="cat-ungrouped" title="Not in a group" count={ungrouped.length} />
          <ul className="list-group">
            <CategoryRows cats={ungrouped} groupId="" spending={spending} run={run} />
          </ul>
          <p className="cat-section-foot">
            Spending here isn’t counted in any group. Move it to one.
          </p>
        </section>
      )}

      <section className="cat-section" aria-labelledby="cat-add-group">
        <SectionHead id="cat-add-group" title="Add a group" />
        {full ? (
          <p className="cat-section-foot">You have the maximum of {MAX_BUDGET_GROUPS} groups.</p>
        ) : (
          <>
            <ul className="list-group">
              <InlineAdd
                label="New group name"
                placeholder="Group name"
                button="Add group"
                onAdd={(name) => run(() => addGroup(store, { name }), 'Group added')}
              />
            </ul>
            <p className="cat-section-foot">
              For example “Business”, “Car” or “Kids”. New groups start with no goal: give them one
              above.
            </p>
          </>
        )}
      </section>

      {data.accounts
        .filter((a) => a.active && a.workspace === 'business')
        .slice(0, 1)
        .map((a) => (
          <BusinessSection key={a.id} name={a.name} categories={data.categories} run={run} />
        ))}

      <section className="cat-section" aria-labelledby="cat-income">
        <SectionHead id="cat-income" title="Income" count={income.length} />
        <ul className="list-group">
          <CategoryRows cats={income} groupId="income" spending={spending} run={run} />
          <InlineAdd
            label="New Income category"
            onAdd={(name) =>
              run(() => addCategory(store, { name, groupId: 'income' }), 'Added to Income')
            }
          />
        </ul>
        {incomeInGroups.length > 0 && (
          <p className="cat-section-foot">
            {incomeInGroups.map((c) => c.name).join(', ')}: money coming back into a group, so it
            reduces that group instead of counting as income.
          </p>
        )}
      </section>

      {hidden.length > 0 && (
        <details className="cat-hidden">
          <summary>Hidden categories ({hidden.length})</summary>
          <ul className="list-group">
            {hidden.map((c) => (
              <li key={c.id} className="list-group-item">
                <div className="list-row">
                  <span className="list-row-main">
                    <span className="list-row-title">{c.name}</span>
                  </span>
                  <span className="list-row-trail">
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Show ${c.name}`}
                      onClick={() =>
                        void run(
                          () => setCategoryArchived(store, c.id, false),
                          `${c.name} shown again`,
                        )
                      }
                    >
                      Show
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="cat-page-foot">
        Tap a category to rename it, move it to another group or hide it. Hiding keeps its past
        transactions; transactions move with a category when you change its group.
      </p>
      {statusNode}
    </>
  );
}
