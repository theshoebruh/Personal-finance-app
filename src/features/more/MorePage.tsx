import { Link } from 'react-router';
import { useSync } from '@/app/SyncContext';
import { MORE_GROUPS } from '@/app/nav';
import { ListGroup, ListRow } from '@/components/ListRow';
import { PageHeader } from '@/components/PageHeader';
import { SyncPill } from '@/features/settings/SyncCard';

/** The phone's More tab: every page that doesn't have its own tab, in three groups. */
export function MorePage() {
  const sync = useSync();
  return (
    <>
      <PageHeader title="More" />
      <div className="list-stack">
        {MORE_GROUPS.map((group) => (
          <ListGroup key={group.label} header={group.label}>
            {group.items.map((n) => (
              <ListRow
                key={n.to}
                to={n.to}
                state={{ fromLabel: 'More' }}
                icon={n.icon}
                title={n.label}
                subtitle={n.hint}
              />
            ))}
          </ListGroup>
        ))}
        <p className="small faint more-footer">
          {sync ? (
            <Link to="/settings" className="sync-pill-link">
              <SyncPill />
            </Link>
          ) : (
            'Your data is stored on this device only. Back up regularly from Settings.'
          )}
        </p>
      </div>
    </>
  );
}
