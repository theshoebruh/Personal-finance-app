import type { ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useSync } from '@/app/SyncContext';
import { useFinanceData } from '@/app/AppContext';
import { Card, Loading, useStatus } from '@/components/ui';
import { ListGroup, ListRow } from '@/components/ListRow';
import { PageHeader, type FromState } from '@/components/PageHeader';
import { Icon } from '@/components/icons';
import { BackupSection } from './BackupSection';
import { DataSection, useHasDemo } from './DataSection';
import { PlanForm } from './PaySection';
import { SyncCard, statusText } from './SyncCard';
import './settings.css';

export type SettingsSection = 'pay' | 'sync' | 'backup' | 'data';

const SECTION_TITLES: Record<SettingsSection, string> = {
  pay: 'Pay & period',
  sync: 'Sync & sign-in',
  backup: 'Backup & restore',
  data: 'Data & demo',
};

function isSection(v: string | null): v is SettingsSection {
  return v !== null && v in SECTION_TITLES;
}

function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

/** Shown in the Sync section when this build has no account sign-in (local-only mode). */
function LocalOnlyCard() {
  return (
    <Card title="This device only">
      <div className="stack">
        <p className="small">
          Sign-in and sync aren’t set up in this version of the app, so your data lives only in this
          browser on this device. It doesn’t sync between your phone and PC.
        </p>
        <p className="small muted">
          Ask needs an account, so it works only in the signed-in version. To keep your data safe,
          download a backup regularly from Backup &amp; restore.
        </p>
      </div>
    </Card>
  );
}

function AboutRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="list-group-item">
      <details className="settings-disclosure">
        <summary className="list-row">
          <span className="list-row-main">
            <span className="list-row-title">{title}</span>
          </span>
          <span className="list-row-trail settings-disclosure-chevron" aria-hidden="true">
            <Icon name="chevron-down" size={16} />
          </span>
        </summary>
        <div className="settings-disclosure-body small muted">{children}</div>
      </details>
    </li>
  );
}

function SettingsIndex() {
  const data = useFinanceData();
  const sync = useSync();
  const [demo] = useHasDemo();
  if (!data) return <Loading />;
  const s = data.settings;
  const from = { fromLabel: 'Settings' } satisfies FromState;
  const paySummary = [
    s.paydayDayOfMonth ? `Payday ${ordinal(s.paydayDayOfMonth)}` : 'Payday: month-end',
    s.budgetPeriodMode === 'pay_period' ? 'Payday to payday' : 'Calendar month',
  ].join(' · ');

  return (
    <div className="list-stack settings-index">
      <ListGroup header="Pay & period">
        <ListRow
          to={{ search: '?section=pay' }}
          state={from}
          icon="calendar"
          title="Salary, payday and budget period"
          subtitle={paySummary}
        />
      </ListGroup>
      <ListGroup header="Sync & account">
        <ListRow
          to={{ search: '?section=sync' }}
          state={from}
          icon="repeat"
          title="Sync & sign-in"
          subtitle={sync ? statusText(sync.status) : 'This device only'}
        />
      </ListGroup>
      <ListGroup header="Backup">
        <ListRow
          to={{ search: '?section=backup' }}
          state={from}
          icon="file"
          title="Backup & restore"
          subtitle="Download, copy or restore a backup"
        />
        <ListRow
          to="/import"
          state={from}
          icon="import"
          title="Import statement"
          subtitle="Bring in a CSV from your bank"
        />
      </ListGroup>
      <ListGroup header="Data & demo">
        <ListRow
          to={{ search: '?section=data' }}
          state={from}
          icon="trash"
          title="Demo data and deleting data"
          subtitle={demo ? 'Demo data is loaded' : 'Load demo data or delete everything'}
        />
      </ListGroup>
      <ListGroup header="About">
        <AboutRow title="Bank connections">
          This app does <strong>not</strong> connect to Capitec or any other bank, and never asks
          for banking usernames, passwords, PINs or OTPs. It cannot read SMS messages or
          notifications on iPhone. A consent-based bank-data provider may be investigated later,
          only after checking that it supports Capitec transaction history, its terms and its
          privacy obligations.
        </AboutRow>
        <AboutRow title="About these numbers">
          Figures are estimates from the data you enter and the assumptions shown with each number.
          They are not financial advice, and business figures are not formal accounting or tax
          results.
        </AboutRow>
      </ListGroup>
    </div>
  );
}

export function SettingsPage() {
  const data = useFinanceData();
  const sync = useSync();
  const { statusNode, setStatus } = useStatus();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const raw = params.get('section');
  const section = isSection(raw) ? raw : null;

  if (!section) {
    return (
      <>
        <PageHeader title="Settings" />
        <SettingsIndex />
      </>
    );
  }

  // Opened from the index: Back pops history. Deep-linked: Back goes to the index.
  const cameFromIndex =
    (location.state as FromState | null)?.fromLabel === 'Settings' && location.key !== 'default';
  const back = cameFromIndex
    ? { label: 'Settings', onClick: () => void navigate(-1) }
    : { label: 'Settings', to: '/settings' };

  return (
    <>
      <PageHeader title={SECTION_TITLES[section]} back={back} />
      <div className="settings-section" data-section={section}>
        {section === 'pay' &&
          (data ? (
            <PlanForm
              key={data.settings.updatedAt}
              data={data}
              onSaved={(m) => setStatus({ tone: 'success', text: m })}
            />
          ) : (
            <Loading />
          ))}
        {section === 'sync' && (sync ? <SyncCard /> : <LocalOnlyCard />)}
        {section === 'backup' && <BackupSection />}
        {section === 'data' && <DataSection />}
      </div>
      {statusNode}
    </>
  );
}
