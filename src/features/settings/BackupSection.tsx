import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/app/AppContext';
import { useSync } from '@/app/SyncContext';
import { IS_ARTIFACT } from '@/app/env';
import { useConfirm } from '@/components/ConfirmDialog';
import { ListGroup, ListRow } from '@/components/ListRow';
import { Sheet } from '@/components/Sheet';
import { Icon } from '@/components/icons';
import { Alert, readFileText, useStatus } from '@/components/ui';
import {
  type Backup,
  backupFileName,
  exportBackup,
  parseBackup,
  restoreBackup,
} from '@/services/backupService';

function downloadJson(data: unknown, fileName: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function BackupTextSheet({ text, onClose }: { text: string; onClose: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<'yes' | 'select' | null>(null);
  const copy = () => {
    // Called directly in the click handler so the browser allows clipboard access.
    navigator.clipboard
      .writeText(text)
      .then(() => setCopied('yes'))
      .catch(() => {
        ref.current?.select();
        setCopied('select');
      });
  };
  return (
    <Sheet
      title="Backup text"
      onClose={onClose}
      initialFocus={false}
      footer={
        <button type="button" className="btn btn-primary btn-lg btn-block" onClick={copy}>
          Copy to clipboard
        </button>
      }
    >
      <div className="stack" role="region" aria-label="Backup text">
        <label className="small muted" htmlFor="backup-text">
          Backup text ({(text.length / 1024).toFixed(0)} KB). Keep it private — it isn’t encrypted.
        </label>
        <textarea
          id="backup-text"
          ref={ref}
          readOnly
          rows={6}
          value={text}
          onFocus={(e) => e.target.select()}
        />
        <p className="small muted" aria-live="polite">
          {copied === 'yes' && 'Copied.'}
          {copied === 'select' &&
            'Copying was blocked here. The text is selected — copy it manually.'}
        </p>
      </div>
    </Sheet>
  );
}

/** Backup & restore: download, copy, restore from a file or pasted text, and storage info. */
export function BackupSection() {
  const sync = useSync();
  const { store } = useApp();
  const { run, statusNode, setStatus } = useStatus();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [backupText, setBackupText] = useState<string | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [storageInfo, setStorageInfo] = useState<{
    persisted: boolean | null;
    usage?: number;
  } | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
        const est = navigator.storage?.estimate ? await navigator.storage.estimate() : undefined;
        setStorageInfo({ persisted, ...(est?.usage !== undefined ? { usage: est.usage } : {}) });
      } catch {
        setStorageInfo({ persisted: null });
      }
    })();
  }, []);

  async function onFile(file: File) {
    if (file.size > 50 * 1024 * 1024) {
      setStatus({ tone: 'negative', text: 'That file is too large to be a backup from this app.' });
      return;
    }
    await run(async () => setPending(parseBackup(await readFileText(file))));
    if (fileRef.current) fileRef.current.value = '';
  }

  const copyText = () =>
    void run(async () => setBackupText(JSON.stringify(await exportBackup(store))));

  return (
    <>
      <section className="card settings-card" aria-labelledby="backup-title">
        <h2 id="backup-title" className="visually-hidden">
          Backup
        </h2>
        <p className="small">
          {sync
            ? 'Your data syncs to your account, but a backup is still your safety net against mistakes (deleting something on one device deletes it everywhere).'
            : 'Your data lives only in this browser on this device. It doesn’t sync between devices, and it can be lost if browser data is cleared.'}{' '}
          Back up regularly and keep the backup somewhere private.
        </p>
        <Alert tone="warning">
          Backups are not encrypted. They contain your financial records.
        </Alert>
        <button
          type="button"
          className="btn btn-primary btn-lg btn-block"
          onClick={() =>
            IS_ARTIFACT
              ? copyText()
              : void run(async () => {
                  const b = await exportBackup(store);
                  downloadJson(b, backupFileName(b.exportedAt));
                }, 'Backup downloaded')
          }
        >
          {IS_ARTIFACT ? 'Copy backup text…' : 'Download backup file'}
        </button>
      </section>

      <div className="list-stack">
        <ListGroup header="More ways to back up and restore">
          {!IS_ARTIFACT && (
            <ListRow
              icon="file"
              title="Copy backup text…"
              subtitle="To paste on another device"
              hasPopup="dialog"
              onClick={copyText}
            />
          )}
          <li className="list-group-item">
            <label className="list-row" htmlFor="restore-file">
              <span className="list-row-lead">
                <span className="list-row-icon">
                  <Icon name="import" size={18} />
                </span>
              </span>
              <span className="list-row-main">
                <span className="list-row-title">Restore from file…</span>
                <span className="list-row-sub">A .json backup from this app</span>
              </span>
              <span className="list-row-trail">
                <span className="list-row-chevron">
                  <Icon name="chevron-right" size={16} />
                </span>
              </span>
            </label>
            <input
              id="restore-file"
              ref={fileRef}
              className="visually-hidden"
              type="file"
              accept="application/json,.json,.txt"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFile(f);
              }}
            />
          </li>
          <ListRow
            icon="edit"
            title="Paste backup text…"
            subtitle="Copied from another device"
            hasPopup="dialog"
            onClick={() => setPasteOpen(true)}
          />
        </ListGroup>
      </div>

      <details className="explainer settings-explainer">
        <summary>Moving to another device</summary>
        <p className="small muted">
          Copy the backup text here, send it to yourself privately (for example in a note), then on
          the other device open Settings → Backup &amp; restore → Paste backup text, and choose
          Replace.
        </p>
      </details>
      <details className="explainer settings-explainer">
        <summary>Storage on this device</summary>
        <p className="small muted">
          {storageInfo?.persisted === true &&
            'The browser has granted persistent storage, so data is less likely to be cleared automatically.'}
          {storageInfo?.persisted === false &&
            'Storage is “best effort”: the browser may clear it under storage pressure (Safari can remove data for sites not used for a while). Keep backups.'}
          {storageInfo?.persisted === null &&
            'This browser does not report storage persistence. Keep backups.'}
          {storageInfo?.usage !== undefined &&
            ` Using about ${(storageInfo.usage / 1024).toFixed(0)} KB.`}
        </p>
        {storageInfo?.persisted === false && navigator.storage?.persist && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              void run(async () => {
                const ok = await navigator.storage.persist();
                setStorageInfo((s) => ({ ...s, persisted: ok }));
                if (!ok) throw new Error('The browser declined. Keep regular backups.');
              }, 'Persistent storage granted')
            }
          >
            Ask the browser to keep data
          </button>
        )}
      </details>

      {backupText && <BackupTextSheet text={backupText} onClose={() => setBackupText(null)} />}

      {pasteOpen && (
        <Sheet
          title="Paste backup"
          onClose={() => setPasteOpen(false)}
          footer={
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              disabled={pasted.trim() === ''}
              onClick={() =>
                void run(async () => {
                  setPending(parseBackup(pasted.trim()));
                  setPasteOpen(false);
                  setPasted('');
                })
              }
            >
              Check backup
            </button>
          }
        >
          <div className="stack" role="region" aria-label="Paste backup">
            <label className="small" htmlFor="paste-backup">
              Paste the backup text copied from another device
            </label>
            <textarea
              id="paste-backup"
              rows={6}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              spellCheck={false}
            />
          </div>
        </Sheet>
      )}

      {pending && (
        <Sheet title="Restore this backup?" onClose={() => setPending(null)}>
          <div className="stack" role="region" aria-label="Confirm restore">
            <p>
              Backup from <strong>{pending.exportedAt.slice(0, 10)}</strong>:{' '}
              {pending.data.accounts.length} accounts, {pending.data.transactions.length}{' '}
              transactions, {pending.data.goals.length} goals.
            </p>
            <p className="small muted">
              <strong>Merge</strong> adds or updates records by ID (restoring twice won't duplicate
              anything). <strong>Replace</strong> deletes everything on this device first — use it
              after data loss or when moving to another device.
            </p>
            <div className="settings-sheet-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() =>
                  void run(async () => {
                    await restoreBackup(store, pending, 'merge');
                    setPending(null);
                  }, 'Backup merged')
                }
              >
                Merge into current data
              </button>
              <button
                type="button"
                className="btn btn-danger btn-lg"
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Replace all data on this device?',
                    message: 'Everything here is deleted and replaced with the backup.',
                    confirmLabel: 'Replace all data',
                    danger: true,
                  });
                  if (ok) {
                    void run(async () => {
                      await restoreBackup(store, pending, 'replace');
                      setPending(null);
                    }, 'Data replaced from backup');
                  }
                }}
              >
                Replace all data
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>
                Cancel
              </button>
            </div>
          </div>
        </Sheet>
      )}
      {statusNode}
    </>
  );
}
