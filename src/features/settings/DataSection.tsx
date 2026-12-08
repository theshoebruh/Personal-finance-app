import { useEffect, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { useSync } from '@/app/SyncContext';
import { useConfirm } from '@/components/ConfirmDialog';
import { ListGroup, ListRow } from '@/components/ListRow';
import { useStatus } from '@/components/ui';
import { deleteAllData } from '@/services/backupService';
import { clearDemoData, hasDemoData, loadDemoData } from '@/services/demoService';

/** Whether demo records are loaded (for the section and the index subtitle). */
export function useHasDemo(): [boolean, () => void] {
  const { store } = useApp();
  const [demo, setDemo] = useState(false);
  const refresh = () => void hasDemoData(store).then(setDemo);
  useEffect(refresh, [store]);
  return [demo, refresh];
}

/** Demo data and the danger zone (delete all data). */
export function DataSection() {
  const sync = useSync();
  const { store, today } = useApp();
  const { run, statusNode, setStatus } = useStatus();
  const confirm = useConfirm();
  const [demo, refreshDemo] = useHasDemo();

  async function deleteAll() {
    const ok = await confirm({
      title: 'Delete all data on this device?',
      message: sync
        ? 'This also deletes your data from your account, so it disappears from all your devices. It cannot be undone. Copy a backup first if you might need it.'
        : 'This cannot be undone. Copy a backup first if you might need it.',
      confirmLabel: 'Delete everything',
      danger: true,
      requireText: 'DELETE',
    });
    if (ok) {
      void run(async () => {
        await deleteAllData(store);
        refreshDemo();
      }, 'All data deleted');
    }
  }

  return (
    <div className="list-stack">
      <ListGroup
        header="Demo data"
        footer="Demo records are labelled “Demo” and can be removed without touching your own data. Demo data never changes your settings."
      >
        {demo ? (
          <ListRow
            icon="trash"
            title="Clear demo data"
            chevron={false}
            onClick={() =>
              void run(async () => {
                const n = await clearDemoData(store);
                refreshDemo();
                setStatus({ tone: 'success', text: `Removed ${n} demo records` });
              })
            }
          />
        ) : (
          <ListRow
            icon="play"
            title="Load demo data"
            chevron={false}
            onClick={() =>
              void run(async () => {
                await loadDemoData(store, today);
                refreshDemo();
              }, 'Demo data loaded')
            }
          />
        )}
      </ListGroup>

      <ListGroup
        header="Danger zone"
        footer={`Permanently removes every account, transaction, goal and setting from this device${
          sync ? ' and from your synced account' : ''
        }.`}
      >
        <ListRow
          title="Delete all data…"
          tone="danger"
          chevron={false}
          hasPopup="dialog"
          onClick={() => void deleteAll()}
        />
      </ListGroup>
      {statusNode}
    </div>
  );
}
