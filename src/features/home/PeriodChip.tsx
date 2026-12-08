import { useRef, useState } from 'react';
import type { BudgetPeriod } from '@/domain/calculations/period';
import type { IsoDate } from '@/domain/dates';
import { DateText } from '@/components/ui';
import { Icon } from '@/components/icons';
import { Sheet } from '@/components/Sheet';
import { ListGroup, ListRow } from '@/components/ListRow';

/** "1 Dec": the chip is short; the sheet shows the full dates. */
function shortDate(date: IsoDate): string {
  const [, m, d] = date.split('-').map(Number);
  const month = new Date(Date.UTC(2000, (m ?? 1) - 1, 1)).toLocaleString('en-ZA', {
    month: 'short',
    timeZone: 'UTC',
  });
  return `${d} ${month}`;
}

/**
 * The period chip under the Home title ("1 Dec – 31 Dec · day 8 of 31"). Read-only context: it
 * opens a small sheet with the period's dates and mode, and links to the payday settings.
 */
export function PeriodChip({
  period,
  dayNumber,
  totalDays,
}: {
  period: BudgetPeriod;
  dayNumber: number;
  totalDays: number;
}) {
  const [open, setOpen] = useState(false);
  const chipRef = useRef<HTMLButtonElement>(null);
  const summary = period.awaitingSalarySince ? (
    <>
      Since {shortDate(period.start)} · day {dayNumber} · waiting for salary
    </>
  ) : (
    <>
      {shortDate(period.start)} – {shortDate(period.end)} · day {dayNumber} of {totalDays}
    </>
  );
  return (
    <>
      <button
        ref={chipRef}
        type="button"
        className="chip home-chip"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span className="home-chip-label">{summary}</span>
        <Icon name="chevron-down" size={16} />
      </button>
      {open && (
        <Sheet
          title="This period"
          titleStyle="plain"
          onClose={() => setOpen(false)}
          returnFocus={chipRef}
        >
          <div className="list-stack">
            <ListGroup label="Period">
              <ListRow
                title="Dates"
                trailing={
                  <span>
                    <DateText date={period.start} /> – <DateText date={period.end} />
                  </span>
                }
              />
              <ListRow
                title="Day"
                trailing={
                  period.awaitingSalarySince
                    ? `${dayNumber} · waiting for salary`
                    : `${dayNumber} of ${totalDays}`
                }
              />
              <ListRow
                title="Runs"
                trailing={period.mode === 'pay_period' ? 'Payday to payday' : 'Calendar month'}
              />
            </ListGroup>
            <ListGroup label="Payday">
              <ListRow
                to="/settings?section=pay"
                state={{ fromLabel: 'Home' }}
                icon="calendar"
                title="Salary coming early?"
                subtitle="Start the next period on the day it lands"
              />
              <ListRow
                to="/settings?section=pay"
                state={{ fromLabel: 'Home' }}
                icon="settings"
                title="Change payday"
                subtitle="Payday and how periods run"
              />
            </ListGroup>
          </div>
        </Sheet>
      )}
    </>
  );
}
