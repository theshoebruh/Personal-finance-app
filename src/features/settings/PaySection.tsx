import { useState, type FormEvent } from 'react';
import { useApp, type FinanceData } from '@/app/AppContext';
import { budgetableIncome, savingsRateWarning, savingsTarget } from '@/domain/calculations/income';
import { budgetPeriod, nextPayday, salaryReceiptDates } from '@/domain/calculations/period';
import { centsToDecimalString, parseAmountToCents } from '@/domain/money';
import { updateSettings } from '@/services/settingsService';
import { Alert, DateText, Field, Money } from '@/components/ui';
import { StickyActions } from '@/components/StickyActions';

/** Off in the simple layout: tithe, savings %, available-to-spend and emergency-fund settings. */
const SHOW_ADVANCED_PLAN = false;

export const PLAN_FORM_ID = 'settings-plan-form';

/** Salary, payday, early payday and budget period, with Save settings pinned in the thumb zone. */
export function PlanForm({ data, onSaved }: { data: FinanceData; onSaved: (m: string) => void }) {
  const { store, today } = useApp();
  const s = data.settings;
  const [salary, setSalary] = useState(centsToDecimalString(s.monthlySalaryCents));
  const [tithe, setTithe] = useState(centsToDecimalString(s.monthlyTitheCents));
  const [rate, setRate] = useState(String(s.savingsRatePercent));
  const [payday, setPayday] = useState(s.paydayDayOfMonth?.toString() ?? '');
  const [override, setOverride] = useState(s.nextPaydayOverride ?? '');
  const [showOverride, setShowOverride] = useState(Boolean(s.nextPaydayOverride));
  const [mode, setMode] = useState(s.budgetPeriodMode);
  const [strict, setStrict] = useState(s.strictBudgetCap);
  const [reserve, setReserve] = useState(s.reservePlannedSavings);
  const [efMonths, setEfMonths] = useState(String(s.emergencyFundMonths));
  const [efFixed, setEfFixed] = useState(
    s.emergencyFundFixedTargetCents === null
      ? ''
      : centsToDecimalString(s.emergencyFundFixedTargetCents),
  );
  const [essential, setEssential] = useState(
    s.essentialMonthlyOverrideCents === null
      ? ''
      : centsToDecimalString(s.essentialMonthlyOverrideCents),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const salaryCents = parseAmountToCents(salary);
  const titheCents = parseAmountToCents(tithe);
  const rateNum = Number(rate);
  const preview =
    salaryCents !== null && titheCents !== null && rateNum >= 0 && rateNum <= 100
      ? {
          base: budgetableIncome(salaryCents, titheCents),
          target: savingsTarget(budgetableIncome(salaryCents, titheCents), rateNum),
        }
      : null;
  const rateWarn = Number.isFinite(rateNum) ? savingsRateWarning(rateNum) : null;
  const paydayNum = payday === '' ? null : Number(payday);
  const validPayday =
    paydayNum !== null && Number.isInteger(paydayNum) && paydayNum >= 1 && paydayNum <= 31
      ? paydayNum
      : null;
  // Preview with the values being edited, including salary that already arrived early or late.
  const pay = {
    paydayDayOfMonth: validPayday,
    nextPaydayOverride: override || null,
    receivedPaydays: salaryReceiptDates(today, s, data.recurringRules, data.transactions),
  };
  const nextPd = validPayday !== null ? nextPayday(today, pay) : null;
  const periodPreview = budgetPeriod(today, { ...pay, budgetPeriodMode: mode });
  // What the period would be without the early-payday date, to point out when it moves the start.
  const periodWithoutOverride = budgetPeriod(today, {
    ...pay,
    nextPaydayOverride: null,
    budgetPeriodMode: mode,
  });
  const overrideMovesStart =
    Boolean(override) && periodPreview.start !== periodWithoutOverride.start;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (salaryCents === null || salaryCents < 0) errs.salary = 'Enter a valid amount';
    if (titheCents === null || titheCents < 0) errs.tithe = 'Enter a valid amount';
    if (salaryCents !== null && titheCents !== null && titheCents > salaryCents) {
      errs.tithe = 'Tithe is larger than the salary';
    }
    if (
      !Number.isFinite(rateNum) ||
      rateNum < 0 ||
      rateNum > 100 ||
      Math.round(rateNum * 100) !== rateNum * 100
    ) {
      errs.rate = 'Enter a percentage from 0 to 100 (up to 2 decimals)';
    }
    if (paydayNum !== null && (!Number.isInteger(paydayNum) || paydayNum < 1 || paydayNum > 31)) {
      errs.payday = 'Enter a day from 1 to 31, or leave blank';
    }
    const months = Number(efMonths);
    if (!Number.isInteger(months) || months < 1 || months > 24) errs.efMonths = 'Enter 1–24 months';
    const fixed = efFixed.trim() === '' ? null : parseAmountToCents(efFixed);
    if (efFixed.trim() !== '' && (fixed === null || fixed < 0))
      errs.efFixed = 'Enter a valid amount or leave blank';
    const ess = essential.trim() === '' ? null : parseAmountToCents(essential);
    if (essential.trim() !== '' && (ess === null || ess < 0))
      errs.essential = 'Enter a valid amount or leave blank';
    setErrors(errs);
    if (Object.keys(errs).length > 0 || salaryCents === null || titheCents === null) return;
    try {
      await updateSettings(store, {
        monthlySalaryCents: salaryCents,
        monthlyTitheCents: titheCents,
        savingsRatePercent: rateNum,
        paydayDayOfMonth: paydayNum,
        nextPaydayOverride: override || null,
        budgetPeriodMode: mode,
        strictBudgetCap: strict,
        reservePlannedSavings: reserve,
        emergencyFundMonths: months,
        emergencyFundFixedTargetCents: fixed,
        essentialMonthlyOverrideCents: ess,
        onboardingComplete: true,
      });
      onSaved('Settings saved');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <form
        id={PLAN_FORM_ID}
        className="form settings-form"
        onSubmit={submit}
        noValidate
        aria-label="Budget settings"
      >
        {submitError && <Alert tone="negative">{submitError}</Alert>}
        <fieldset className="settings-fieldset">
          <legend>Salary</legend>
          <Field
            label="Usual monthly salary (R)"
            htmlFor="s-salary"
            error={errors.salary}
            hint="Helps recognise the day your salary arrives, which starts a new period."
          >
            <input
              id="s-salary"
              inputMode="decimal"
              value={salary}
              onChange={(e) => setSalary(e.target.value)}
            />
          </Field>
          {SHOW_ADVANCED_PLAN && (
            <>
              <Field label="Monthly tithe (R)" htmlFor="s-tithe" error={errors.tithe}>
                <input
                  id="s-tithe"
                  inputMode="decimal"
                  value={tithe}
                  onChange={(e) => setTithe(e.target.value)}
                />
              </Field>
              <Field
                label="Savings target (%)"
                htmlFor="s-rate"
                error={errors.rate}
                hint={
                  rateWarn === 'high'
                    ? 'That is a high target — check it leaves enough for essentials.'
                    : rateWarn === 'zero'
                      ? 'No savings will be planned.'
                      : 'Applied to salary after tithe.'
                }
              >
                <input
                  id="s-rate"
                  inputMode="decimal"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
              </Field>
            </>
          )}
          {SHOW_ADVANCED_PLAN && preview && (
            <p className="small muted">
              Budgetable salary <Money cents={preview.base} /> · savings target{' '}
              <Money cents={preview.target} /> a month. These are defaults you can change; other
              income is tracked as it is recorded.
            </p>
          )}
        </fieldset>

        <fieldset className="settings-fieldset">
          <legend>Payday and budget period</legend>
          <Field
            label="Payday (day of month)"
            htmlFor="s-payday"
            error={errors.payday}
            hint={
              nextPd ? (
                <>
                  Next payday: <DateText date={nextPd} />
                </>
              ) : (
                'Leave blank to use month-end.'
              )
            }
          >
            <input
              id="s-payday"
              inputMode="numeric"
              value={payday}
              onChange={(e) => setPayday(e.target.value)}
              placeholder="e.g. 25"
            />
          </Field>
          {showOverride || override ? (
            <Field
              label="Salary paid early on"
              htmlFor="s-override"
              hint="Only for a one-off early payday, e.g. before a weekend or public holiday."
            >
              <div className="input-with-action">
                <input
                  id="s-override"
                  type="date"
                  value={override}
                  onChange={(e) => setOverride(e.target.value)}
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setOverride('');
                    setShowOverride(false);
                  }}
                >
                  Remove
                </button>
              </div>
            </Field>
          ) : (
            <button
              type="button"
              className="btn btn-ghost settings-inline-link"
              onClick={() => setShowOverride(true)}
            >
              Salary coming early this month?
            </button>
          )}
          <Field label="Budget period" htmlFor="s-mode">
            <select
              id="s-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as typeof mode)}
            >
              <option value="calendar_month">Calendar month</option>
              <option value="pay_period">Payday to payday</option>
            </select>
          </Field>
          <p className="settings-period-preview" aria-live="polite">
            Current budget period: <DateText date={periodPreview.start} /> –{' '}
            <DateText date={periodPreview.end} />
            {mode === 'pay_period' && validPayday === null && ' (set a payday to use pay periods)'}
          </p>
          {overrideMovesStart && (
            <p className="small warning-text" role="status">
              Because of the early payday on <DateText date={override} />, the period starts then
              instead of <DateText date={periodWithoutOverride.start} />. If your salary didn’t
              arrive early, remove it.
            </p>
          )}
          {mode === 'calendar_month' && validPayday !== null && (
            <div className="settings-suggest">
              <p className="small muted">
                Choose <strong>Payday to payday</strong> to budget from one payday to the day before
                the next, so your limits match when your salary arrives.
              </p>
              <button type="button" className="btn btn-sm" onClick={() => setMode('pay_period')}>
                Use payday to payday
              </button>
            </div>
          )}
          <details className="explainer">
            <summary>How periods work</summary>
            <p className="small muted">
              A payday of 29–31 falls on the last day of shorter months. If salary arrives up to 10
              days early or 5 days late, the new period starts on the day it arrives, provided it is
              categorised as Salary or matched to your Salary recurring item. If it’s not in yet on
              payday, the current period keeps going until it arrives (up to 5 days). Use “Salary
              coming early” only to plan ahead for a known early payday. Changing the period never
              deletes or changes any transactions.
            </p>
          </details>
        </fieldset>

        {SHOW_ADVANCED_PLAN && (
          <>
            <fieldset className="settings-fieldset">
              <legend>Available-to-spend options</legend>
              <label className="check">
                <input
                  type="checkbox"
                  checked={strict}
                  onChange={(e) => setStrict(e.target.checked)}
                />
                Cap available-to-spend at my remaining wants budget (when wants limits are set)
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={reserve}
                  onChange={(e) => setReserve(e.target.checked)}
                />
                Reserve this period's planned savings that I haven't set aside yet
              </label>
            </fieldset>

            <fieldset className="settings-fieldset">
              <legend>Emergency fund</legend>
              <Field label="Months of essential expenses" htmlFor="s-efm" error={errors.efMonths}>
                <input
                  id="s-efm"
                  inputMode="numeric"
                  value={efMonths}
                  onChange={(e) => setEfMonths(e.target.value)}
                />
              </Field>
              <Field label="Or a fixed target (R, optional)" htmlFor="s-eff" error={errors.efFixed}>
                <input
                  id="s-eff"
                  inputMode="decimal"
                  value={efFixed}
                  onChange={(e) => setEfFixed(e.target.value)}
                />
              </Field>
              <Field
                label="Essential monthly expenses (R, optional)"
                htmlFor="s-ess"
                error={errors.essential}
                hint="Leave blank to estimate from essential budgets or recent spending."
              >
                <input
                  id="s-ess"
                  inputMode="decimal"
                  value={essential}
                  onChange={(e) => setEssential(e.target.value)}
                />
              </Field>
            </fieldset>
          </>
        )}
      </form>
      <StickyActions>
        <button type="submit" form={PLAN_FORM_ID} className="btn btn-primary">
          Save settings
        </button>
      </StickyActions>
    </>
  );
}
