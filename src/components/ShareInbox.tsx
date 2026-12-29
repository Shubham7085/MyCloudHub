import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CloudUpload, File as FileIcon, Trash2, X } from 'lucide-react';
import { Button } from './ui/Button';
import { useAuthStore } from '../store/authStore';
import { useDriveStore } from '../store/driveStore';
import { usePrefsStore } from '../store/prefsStore';
import { useUploadStore } from '../store/uploadStore';
import { toast } from '../store/toastStore';
import { fmtBytes } from '../lib/notify';

// Share-to-MyCloudHub inbox. The service worker stashes files shared
// from other apps (Gallery, WhatsApp, ...) in Cache Storage and opens
// the app; here the user confirms before anything is uploaded. Files
// are kept (not lost) while signed out, and only cleared on upload
// or discard.
const SHARE_CACHE = 'mycloudhub-share-inbox';

async function readSharedFiles(): Promise<File[]> {
  if (!('caches' in window)) return [];
  try {
    const cache = await caches.open(SHARE_CACHE);
    const metaRes = await cache.match('/__share-inbox__/meta');
    if (!metaRes) return [];
    const meta = await metaRes.json().catch(() => null);
    const count = Number(meta?.count || 0);
    const files: File[] = [];
    for (let i = 0; i < count; i++) {
      const res = await cache.match(`/__share-inbox__/file-${i}`);
      if (!res) continue;
      const blob = await res.blob();
      let name = `shared-file-${i + 1}`;
      try { name = decodeURIComponent(res.headers.get('X-File-Name') || name); } catch { /* keep fallback */ }
      files.push(new File([blob], name, { type: blob.type || 'application/octet-stream' }));
    }
    return files;
  } catch {
    return [];
  }
}

async function clearSharedFiles() {
  try { await caches.delete(SHARE_CACHE); } catch { /* nothing to clear */ }
}

export function ShareInbox() {
  const { isAuthenticated, isLoading } = useAuthStore();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const checkedFor = useRef<string>('');

  const check = useCallback(async () => {
    const found = await readSharedFiles();
    if (found.length) setFiles(found);
  }, []);

  // Check on open, and again after sign-in so a share received while
  // signed out is offered for upload right after logging in.
  useEffect(() => {
    const key = `${isLoading}:${isAuthenticated}`;
    if (checkedFor.current === key) return;
    checkedFor.current = key;
    if (!isLoading) void check();
  }, [isLoading, isAuthenticated, check]);

  if (!files.length || isLoading) return null;

  const totalSize = files.reduce((a, f) => a + f.size, 0);

  const discard = async () => {
    await clearSharedFiles();
    setFiles([]);
    toast('Shared files discarded.');
  };

  const upload = async () => {
    setBusy(true);
    try {
      let drives = useDriveStore.getState().drives;
      if (!drives.length) {
        await useDriveStore.getState().fetchDrives();
        drives = useDriveStore.getState().drives;
      }
      if (!drives.length) {
        toast('Connect a drive first to upload these files.', 'error');
        navigate('/drives');
        return;
      }
      // Same destination rule as the upload button: preferred drive,
      // otherwise the drive with the most free space (smart pooling).
      const prefId = usePrefsStore.getState().defaultDriveId;
      const driveId = (prefId && drives.some(d => d.id === prefId)) ? prefId
        : [...drives].sort((a, b) => ((b.total_space || 0) - (b.used_space || 0)) - ((a.total_space || 0) - (a.used_space || 0)))[0].id;
      const { added } = useUploadStore.getState().addTasks(files, driveId, 'root');
      await clearSharedFiles();
      setFiles([]);
      if (added > 0) toast(`Uploading ${added} shared file${added === 1 ? '' : 's'}.`, 'success');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[130] bg-black/45 backdrop-blur-sm flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Upload shared files">
      <div className="w-full max-w-md rounded-3xl bg-white/90 dark:bg-neutral-900/90 backdrop-blur-xl border border-white/50 dark:border-white/10 shadow-2xl p-5 max-h-[85vh] flex flex-col">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Upload shared files?</h2>
            <p className="text-sm text-muted-foreground mt-1">
              {isAuthenticated
                ? `${files.length} file${files.length === 1 ? '' : 's'} (${fmtBytes(totalSize)}) will be uploaded to your drive with the most free space.`
                : 'Sign in to upload these files. They are saved on this device until you upload or discard them.'}
            </p>
          </div>
          <button onClick={() => setFiles([])} aria-label="Close" className="tap44 shrink-0 rounded-full p-2 text-muted-foreground hover:bg-muted">
            <X className="w-5 h-5" />
          </button>
        </div>

        <ul className="mt-4 space-y-2 overflow-y-auto custom-scrollbar">
          {files.slice(0, 20).map((f, i) => (
            <li key={i} className="flex items-center gap-3 rounded-2xl bg-muted/60 px-3 py-2.5">
              <FileIcon className="w-5 h-5 shrink-0 text-primary" />
              <span className="flex-1 min-w-0 truncate text-sm text-foreground">{f.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{fmtBytes(f.size)}</span>
            </li>
          ))}
          {files.length > 20 && (
            <li className="text-center text-xs text-muted-foreground py-1">and {files.length - 20} more</li>
          )}
        </ul>

        <div className="mt-5 flex gap-2">
          <Button variant="outline" className="flex-1" onClick={discard} disabled={busy}>
            <Trash2 className="w-4 h-4 mr-1.5" /> Discard
          </Button>
          {isAuthenticated ? (
            <Button className="flex-1" onClick={upload} isLoading={busy}>
              <CloudUpload className="w-4 h-4 mr-1.5" /> Upload
            </Button>
          ) : (
            <Button className="flex-1" onClick={() => { setFiles([]); navigate('/login'); }}>
              Sign in to upload
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
